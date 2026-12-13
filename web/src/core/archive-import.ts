// プロジェクトのインポートの下見: 読んだプロジェクトアーカイブ（staged）を、今の機能台帳と今の物（here）で確かめた結果。
// 入る物の数・今の定義に合わない物・入っていないプラグイン・元のレコードのほかに今の物と重なる id・元のレコードがほかのレコードとぶつかるフィールドを返す。
// アーカイブの中身は、元のレコードのアーカイブの範囲（core/archive.ts の archiveScope を、アーカイブの中身だけで組んだ物）と同じでなければならない
// （範囲の外の物を入れさせない）。インポートの書き込みも、書く前にこれで確かめ直す

import { type ArchiveScope, archiveScope } from "./archive"
import { checkBooks, unreadableCodeOf } from "./book-read"
import type { CoreCatalog } from "./core-catalog"
import type { FollowedChange } from "./def/follow-step"
import { rowsWithin } from "./entries"
import { backyardIdOf, type Folders, type Library, type WorkKey } from "./folders"
import { rawBooksOf, rowsById } from "./folders-unreadable"
import { boundRecordChanges, boundRemovals, importRetitles, withoutMissing } from "./mediator"
import { splitId } from "./names"
import { type Condition, keyValuesOf } from "./record-keys"
import { overlaid, type RecordSource } from "./record-source"
import { matchPageCopies, matchRecordVersions, REMOVED, type RecordChange } from "./records"
import { sameData } from "./same"
import { unreadableOwners } from "./unreadable-owners"

// 読んだアーカイブ（zip の archive.json と manifest.json の元のレコード）
export interface StagedArchive {
  root: WorkKey
  records: readonly { subject: string; id: string; body: unknown; defVersion?: number }[] // defVersion はレコードを書いた対象の定義の版（無ければ 1）
  books: readonly { backyard: string; workKey: WorkKey; book: string }[]
  pages: readonly { id: string; body: unknown }[]
  folders: readonly { id: string; body: unknown }[]
  counters: readonly { subject: string; scope: string; next: number }[]
  assets: readonly string[] // 画像の id
}

// 今の物: レコードの読み口・書庫のフォルダ・ページかフォルダの id が今在るか
export interface ImportHere {
  source: RecordSource
  library: Pick<Library, "folders">
  hasEntry(id: string): boolean
}

// 今の定義に合わない物の種類（レコードは種類の id）
type MisfitKind = "root" | "scope" | "page" | "book" | "counter" | string

export interface ImportPreview {
  root: WorkKey
  record: unknown // 直した後の元のレコード
  replaces: boolean // 同じ id の元のレコードが今在る（入れ替える）
  counts: Readonly<Record<string, number>> // 種類の id → 入るレコードの数
  nowCounts: Readonly<Record<string, number>> // 入れ替えるとき、種類の id → 今の元のレコードのアーカイブの範囲のレコードの数（入れ替えでなければ空）
  books: number
  pages: number
  assets: number
  misfits: readonly { kind: MisfitKind; count: number }[] // 今の定義に合わない物（1 つでもあれば入れない）
  missingPlugins: readonly string[] // アーカイブの物の定義を持つのに、入っていないプラグインの id
  collisions: number // 元のレコードのアーカイブの範囲の外で、今の物と id が重なる物の数
  conflicts: readonly string[] // 元のレコードが、今のほかのレコードとぶつかるフィールドの名前（元の種類の archive.conflicts）
}

// 下見で、元のレコードのフィールドを直しても入れられないか（形の合わない物・入っていないプラグイン・重なる id）
export const unfixable = (p: ImportPreview): boolean =>
  p.misfits.length > 0 || p.missingPlugins.length > 0 || p.collisions > 0
// 下見で入れてよいか
export const importable = (p: ImportPreview): boolean => !unfixable(p) && p.conflicts.length === 0

const keyOf = (k: WorkKey) => `${k.subject}\n${k.id}`

// アーカイブ staged を、元のレコードのフィールドを edits で直して（元の種類の archive.edits に書いた物だけ）、今の物 here で確かめる
export const importPreview = (
  catalog: CoreCatalog,
  here: ImportHere,
  staged: StagedArchive,
  edits: Readonly<Record<string, string>>,
): ImportPreview => checked(catalog, here, staged, edits).preview

// インポートが触る物（ページ・フォルダ・レコード）: 入れ替える今の元のレコードのアーカイブの範囲と、アーカイブの中身（常駐が、編集ロックを見るのに使う）
export interface ImportTouched {
  pages: readonly string[]
  folders: readonly string[]
  records: readonly WorkKey[]
}

// 下見と、インポートが触る物
export function previewTouching(
  catalog: CoreCatalog,
  here: ImportHere,
  staged: StagedArchive,
  edits: Readonly<Record<string, string>>,
): { preview: ImportPreview; touched: ImportTouched } {
  const { preview, now } = checked(catalog, here, staged, edits)
  return {
    preview,
    touched: {
      pages: [...new Set([...(now?.pages ?? []), ...staged.pages.map(p => p.id)])],
      folders: [...new Set([...(now?.folders ?? []), ...staged.folders.map(f => f.id)])],
      records: [...(now?.records ?? []), ...staged.records.map(r => ({ subject: r.subject, id: r.id }))],
    },
  }
}

// 下見と、入れ替えるときの今の元のレコードのアーカイブの範囲（インポートの書き込みが組み直さずに使う）
// アーカイブ staged の、今の対象の定義と違う版で書いたレコードを今の版に移し替えた物（移し替えて形に合った物だけ。
// 定義より新しい版の物と、移し替えても合わない物は元のまま残り、下見が今の定義に合わない物にする。そのあとページの写しも移し替える）
function withRecordsMatched(catalog: CoreCatalog, staged: StagedArchive): StagedArchive {
  const versionOf = (subject: string) => catalog.subjects.get(subject)?.version ?? 1
  const other = staged.records.filter(
    r => catalog.subjects.has(r.subject) && (r.defVersion ?? 1) !== versionOf(r.subject),
  )
  if (other.length === 0) return withPageCopiesMatched(catalog, staged)
  const done = matchRecordVersions(
    catalog,
    other.map(r => ({ subject: r.subject, id: r.id, record: r.body, defVersion: r.defVersion ?? 1 })),
  )
  const moved = new Map(done.migrated.map(m => [keyOf(m), m.record]))
  return withPageCopiesMatched(catalog, {
    ...staged,
    records: staged.records.map(r => {
      if (!moved.has(keyOf(r))) return r
      const { defVersion: _, ...rest } = r
      return {
        ...rest,
        body: moved.get(keyOf(r)),
        ...(versionOf(r.subject) > 1 ? { defVersion: versionOf(r.subject) } : {}),
      }
    }),
  })
}

// アーカイブ staged の、ページの写しを持つ種類（対象の定義の pageCopies）のレコードの写しを、今の定義の版に移し替えた物（移し替えられない写しは元のまま）
function withPageCopiesMatched(catalog: CoreCatalog, staged: StagedArchive): StagedArchive {
  const moved = new Map<string, unknown>()
  for (const def of catalog.subjects.values()) {
    if (!def.pageCopies) continue
    const records = Object.fromEntries(staged.records.filter(r => r.subject === def.id).map(r => [r.id, r.body]))
    for (const m of matchPageCopies(catalog, def.id, records).migrated) moved.set(keyOf(m), m.record)
  }
  if (moved.size === 0) return staged
  return {
    ...staged,
    records: staged.records.map(r => (moved.has(keyOf(r)) ? { ...r, body: moved.get(keyOf(r)) } : r)),
  }
}

function checked(
  catalog: CoreCatalog,
  here: ImportHere,
  given: StagedArchive,
  edits: Readonly<Record<string, string>>,
): { preview: ImportPreview; now?: ArchiveScope } {
  const staged = withRecordsMatched(catalog, given)
  const misfits = new Map<MisfitKind, number>()
  const misfit = (kind: MisfitKind, n = 1) => misfits.set(kind, (misfits.get(kind) ?? 0) + n)
  const missing = new Set<string>()
  const installed = installedOwners(catalog)
  const lacking = (owners: Iterable<string>) => {
    for (const o of owners) if (!installed.has(o)) missing.add(o)
  }
  const { root } = staged
  const rootDef = catalog.subjects.get(root.subject)
  const records = staged.records.map(r =>
    r.subject === root.subject && r.id === root.id ? { ...r, body: edited(r.body, edits, rootDef?.archive?.edits) } : r,
  )
  const record = records.find(r => r.subject === root.subject && r.id === root.id)?.body
  if (rootDef?.archive === undefined || record === undefined) misfit("root")
  // レコードは、今の定義の形と確かめ
  const counts: Record<string, number> = {}
  for (const r of records) {
    counts[r.subject] = (counts[r.subject] ?? 0) + 1
    const def = catalog.subjects.get(r.subject)
    if (def === undefined) {
      lacking(ownerOf(r.subject))
      misfit(r.subject)
      continue
    }
    // 今の版に移し替えられなかった物（定義より新しい版の物・移し替えても合わない物）は合わない
    if ((r.defVersion ?? 1) !== (def.version ?? 1)) {
      misfit(r.subject)
      continue
    }
    const read = def.record.safeParse(r.body)
    if (!read.success || (read.data as { id?: unknown }).id !== r.id || (def.check?.(r.body, catalog) ?? []).length > 0)
      misfit(r.subject)
  }
  // ページは今のタイプの形で、ブックは今の読み方で
  const pageRows = staged.pages.map(p => p.body)
  const folderRows = staged.folders.map(f => f.body)
  const pageOf = rowsById(pageRows)
  for (const p of staged.pages) {
    const code = typeof p.body === "object" && p.body !== null ? unreadableCodeOf(catalog, p.body, false) : "W027"
    if (code === null) continue
    misfit("page")
    lacking(unreadableOwners(catalog, { kind: "page", code, row: p.body, outermost: false }, id => pageOf.get(id)))
  }
  const read = checkBooks(catalog, rawBooksOf(pageRows, folderRows))
  const badBooks = new Set(read.warnings.map(w => w.params.book))
  if (badBooks.size > 0) misfit("book", badBooks.size)
  // 番号は、アーカイブのレコードを区切りに持つ物だけ
  const ids = new Set(records.map(r => r.id))
  for (const c of staged.counters) if (!ids.has(c.scope)) misfit("counter")
  // アーカイブの中身は、中身だけで組んだ元のレコードのアーカイブの範囲と同じ
  const outOfScope = record === undefined ? 0 : scopeMismatch(catalog, staged, records)
  if (outOfScope > 0) misfit("scope", outOfScope)
  // 今の物と重なる id（同じ id の元のレコードが在れば、今のその範囲の物は入れ替えで消えるので重ならない）
  const replaces = here.source.byId(root.subject, root.id) !== undefined
  const now = replaces ? archiveScope(catalog, here.source, here.library, root) : undefined
  const nowRecords = new Set(now && !("wrongShape" in now) ? now.records.map(keyOf) : [])
  const nowEntries = new Set(now && !("wrongShape" in now) ? [...now.pages, ...now.folders] : [])
  if (now && "wrongShape" in now) misfit("root")
  const nowCounts: Record<string, number> = {}
  if (now && !("wrongShape" in now)) for (const r of now.records) nowCounts[r.subject] = (nowCounts[r.subject] ?? 0) + 1
  let collisions = 0
  for (const r of records)
    if (!nowRecords.has(keyOf(r)) && here.source.byId(r.subject, r.id) !== undefined) collisions += 1
  for (const e of [...staged.pages, ...staged.folders])
    if (!nowEntries.has(e.id) && here.hasEntry(e.id)) collisions += 1
  // 元のレコードと、今のほかのレコードとのぶつかり
  let conflicts: readonly string[] = []
  const rootRead = rootDef?.record.safeParse(record)
  if (rootDef?.archive && rootRead?.success) {
    const others = Object.entries(here.source.candidates(root.subject, [])).flatMap(([id, o]) => {
      const read = id === root.id ? undefined : rootDef.record.safeParse(o)
      return read?.success ? [read.data] : []
    })
    conflicts = rootDef.archive.conflicts(rootRead.data, others)
  }
  const preview = {
    root,
    record,
    replaces,
    counts,
    nowCounts,
    books: staged.books.length,
    pages: staged.pages.length,
    assets: staged.assets.length,
    misfits: [...misfits].map(([kind, count]) => ({ kind, count })),
    missingPlugins: [...missing].sort(),
    collisions,
    conflicts,
  }
  return { preview, ...(now && !("wrongShape" in now) ? { now } : {}) }
}

// レコード body の、直してよいフィールド fields だけを edits の値にした物
function edited(body: unknown, edits: Readonly<Record<string, string>>, fields: readonly string[] = []): unknown {
  if (typeof body !== "object" || body === null) return body
  const out: Record<string, unknown> = { ...(body as Record<string, unknown>) }
  for (const f of fields) if (edits[f] !== undefined) out[f] = edits[f]
  return out
}

// アーカイブの中身（レコードは records）と、中身だけで組んだ元のレコードのアーカイブの範囲の、食い違う物の数
function scopeMismatch(
  catalog: CoreCatalog,
  staged: StagedArchive,
  records: readonly { subject: string; id: string; body: unknown }[],
): number {
  const bySubject: Record<string, Record<string, unknown>> = {}
  for (const r of records) {
    const table = bySubject[r.subject] ?? {}
    bySubject[r.subject] = table
    table[r.id] = r.body
  }
  const folders: Record<string, unknown> = Object.fromEntries(rowsById(staged.folders.map(f => f.body)))
  // バックヤードの並びは、アーカイブのブックの並びから組む
  for (const b of staged.books) {
    const id = backyardIdOf(b.backyard)
    const row = (folders[id] ?? emptyBackyard(b.backyard)) as { lineup: unknown[] }
    folders[id] = row
    row.lineup.push({ kind: "book", id: b.book, workKey: b.workKey })
  }
  const scope = archiveScope(
    catalog,
    indexedSource(catalog, bySubject),
    { folders: folders as unknown as Folders },
    staged.root,
  )
  if ("wrongShape" in scope) return 1
  const diff = (a: Iterable<string>, b: Iterable<string>) => {
    const [x, y] = [new Set(a), new Set(b)]
    return [...x].filter(k => !y.has(k)).length + [...y].filter(k => !x.has(k)).length
  }
  return (
    diff(scope.records.map(keyOf), records.map(keyOf)) +
    diff(
      scope.books.map(b => b.book),
      staged.books.map(b => b.book),
    ) +
    diff(
      scope.pages,
      staged.pages.map(p => p.id),
    ) +
    diff(
      scope.folders,
      staged.folders.map(f => f.id),
    )
  )
}

// レコード records（種類 → id → レコード）の読み口。合うかもしれない物は、条件の索引キーの値が同じ物（eq の条件の 1 つ目。無ければ種類の全部）
function indexedSource(
  catalog: CoreCatalog,
  records: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
): RecordSource {
  // 種類 → 索引キー → 値 → id → レコード
  const index = new Map<string, Map<string, Map<unknown, Record<string, unknown>>>>()
  for (const [subject, rows] of Object.entries(records)) {
    const def = catalog.subjects.get(subject)
    if (def === undefined) continue
    const bySubject = new Map<string, Map<unknown, Record<string, unknown>>>()
    index.set(subject, bySubject)
    for (const [id, r] of Object.entries(rows))
      for (const [key, value] of Object.entries(keyValuesOf(def, r))) {
        const byKey = bySubject.get(key) ?? new Map<unknown, Record<string, unknown>>()
        bySubject.set(key, byKey)
        const ids = byKey.get(value) ?? {}
        byKey.set(value, ids)
        ids[id] = r
      }
  }
  return {
    byId: (subject, id) => records[subject]?.[id],
    candidates: (subject, where: readonly Condition[]) => {
      const eq = where.find((c): c is Extract<Condition, { eq: unknown }> => "eq" in c)
      if (eq === undefined) return records[subject] ?? {}
      return index.get(subject)?.get(eq.key)?.get(eq.eq) ?? {}
    },
  }
}

// 定義の id の持ち主（プラグインの id）
const ownerOf = (id: string): string[] => {
  const { owner } = splitId(id)
  return owner === null ? [] : [owner]
}

// 機能台帳に定義を持つプラグインの id
function installedOwners(catalog: CoreCatalog): Set<string> {
  const out = new Set<string>()
  for (const list of Object.values(catalog.parts))
    if (Array.isArray(list))
      for (const d of list as unknown[]) {
        const id = (d as { id?: unknown } | null)?.id
        if (typeof id === "string") for (const o of ownerOf(id)) out.add(o)
      }
  return out
}

// インポートで書く物: レコード（消す物は REMOVED）・ページとフォルダ（消す物は row が無い）・変わったブックの id と、
// アノテーションを消す物（入れ替えで消える物と、上書きする物の id）
export interface ImportWrites {
  records: readonly RecordChange[]
  pages: readonly { id: string; row?: unknown }[]
  folders: readonly { id: string; row?: unknown }[]
  books: readonly string[]
  cleared: { pages: readonly string[]; records: readonly WorkKey[]; books: readonly string[] }
}

// アーカイブ staged を、edits で直して今の物 here に書く物。replace は利用者が入れ替えると決めたか。
// 下見で入れられない・入れ替えの在る無しが replace と違えば not-importable。
// 入れ替えは今の範囲との差で書く（ファイルに無い物を消し、それが消えて変わる範囲の外のレコードも同じ書き込みで直す。消えた先の片付け）。
// ファイルの物が、ファイルにもここにも無いレコードを指していれば、それが消えたときと同じに外す（この matomezu に無いワークルームの担当など）
export function importWrites(
  catalog: CoreCatalog,
  here: ImportHere,
  staged: StagedArchive,
  edits: Readonly<Record<string, string>>,
  replace: boolean,
): ImportWrites | "not-importable" {
  staged = withRecordsMatched(catalog, staged)
  const { preview, now = { records: [], books: [], pages: [], folders: [] } } = checked(catalog, here, staged, edits)
  if (!importable(preview) || preview.replaces !== replace) return "not-importable"
  const { root } = staged
  const rootDef = catalog.subjects.get(root.subject)
  const written = new Map<string, RecordChange>()
  for (const r of staged.records) {
    const body =
      r.subject === root.subject && r.id === root.id ? edited(r.body, edits, rootDef?.archive?.edits) : r.body
    written.set(keyOf(r), { subject: r.subject, id: r.id, record: body })
  }
  // ファイルにもここにも無いレコードを指す物を外す（外して消える物は消す物に回す）
  const removed: RecordChange[] = []
  for (const [key, c] of written) {
    const next = withoutMissing(catalog, here.source, written, c)
    if ("wrongShape" in next) return "not-importable"
    if (next.record === REMOVED) {
      written.delete(key)
      removed.push({ subject: c.subject, id: c.id, record: REMOVED })
    } else if (next.record !== c.record) written.set(key, { ...c, record: next.record })
  }
  // 外して消えたレコードのブックと、その中の物は入れない
  const stagedFolderRows = Object.fromEntries(rowsById(staged.folders.map(f => f.body))) as unknown as Folders
  const droppedKeys = new Set(removed.map(keyOf))
  const books = staged.books.filter(b => !droppedKeys.has(keyOf(b.workKey)))
  const leftOut = new Set(
    staged.books
      .filter(b => droppedKeys.has(keyOf(b.workKey)))
      .flatMap(b => {
        const within = rowsWithin(stagedFolderRows, b.book)
        return [...within.pages, ...within.folders]
      }),
  )
  const pages = staged.pages.filter(p => !leftOut.has(p.id))
  const folders = staged.folders.filter(f => !leftOut.has(f.id))
  for (const k of now.records)
    if (!written.has(keyOf(k)) && !droppedKeys.has(keyOf(k))) removed.push({ ...k, record: REMOVED })
  // 行: ファイルの物を置き、今の範囲のうちファイルに無い物を消す
  const keptPages = new Set(pages.map(p => p.id))
  const keptFolders = new Set(folders.map(f => f.id))
  const gonePages = now.pages.filter(id => !keptPages.has(id))
  const goneFolders = now.folders.filter(id => !keptFolders.has(id))
  // 消えた先の片付け: 消すレコード・消す行に結び付くレコードと、それらで変わる物（ファイルの物と、範囲の外の物）を 1 度に
  const removedKeys = new Set(removed.map(keyOf))
  for (const c of boundRemovals(catalog, here.source, [...gonePages, ...goneFolders]))
    if (!written.has(keyOf(c)) && !removedKeys.has(keyOf(c))) {
      removed.push(c)
      removedKeys.add(keyOf(c))
    }
  const changes = [...written.values(), ...removed]
  const bound = boundRecordChanges(catalog, here.source, changes)
  if ("wrongShape" in bound) return "not-importable"
  const out = new Map(changes.map(c => [keyOf(c), c]))
  for (const c of bound.changes) if (out.get(keyOf(c))?.record !== REMOVED) out.set(keyOf(c), c)
  // 元のレコードを直したら、それで名前が変わるブックの名前を直す（フォローステップの onImport）
  const titles = retitledBooks(catalog, here.source, staged, books, [...out.values()])
  if (titles === "refused") return "not-importable"
  // バックヤードの並び: 入れ替えで消えるブックを外し、ファイルのブックを（在れば同じ所に）置く
  const goneBooks = new Set(now.books.map(b => b.book))
  for (const b of books) goneBooks.delete(b.book)
  const backyards = new Map<string, { id: string; lineup: { kind: "book"; id: string; workKey: WorkKey }[] }>()
  for (const b of [...now.books, ...books]) {
    const id = backyardIdOf(b.backyard)
    if (backyards.has(id)) continue
    const row = here.library.folders[id] as unknown as
      | { id: string; lineup: { kind: "book"; id: string; workKey: WorkKey }[] }
      | undefined
    backyards.set(
      id,
      row
        ? { ...row, lineup: row.lineup.filter(r => !goneBooks.has(r.id)) }
        : (emptyBackyard(b.backyard) as { id: string; lineup: { kind: "book"; id: string; workKey: WorkKey }[] }),
    )
  }
  for (const b of books) {
    const row = backyards.get(backyardIdOf(b.backyard))
    if (row && !row.lineup.some(r => r.id === b.book)) row.lineup.push({ kind: "book", id: b.book, workKey: b.workKey })
  }
  const folderRows: ImportWrites["folders"] = [
    ...folders.map(f => {
      const title = titles.get(f.id)
      return { id: f.id, row: title === undefined ? f.body : { ...(f.body as object), title } }
    }),
    ...goneFolders.map(id => ({ id })),
    ...[...backyards.values()].map(row => ({ id: row.id, row })),
  ]
  return {
    records: [...out.values()],
    pages: [...pages.map(p => ({ id: p.id, row: p.body })), ...gonePages.map(id => ({ id }))],
    folders: folderRows,
    books: [...new Set([...books.map(b => b.book), ...goneBooks])],
    cleared: {
      pages: [...new Set([...now.pages, ...staged.pages.map(p => p.id)])],
      records: [
        ...new Map([...now.records, ...staged.records].map(k => [keyOf(k), { subject: k.subject, id: k.id }])).values(),
      ],
      books: [...new Set([...now.books.map(b => b.book), ...staged.books.map(b => b.book)])],
    },
  }
}

// 書くレコード changes で、元のレコードがファイルの値から変わったとき、入れるブック books のうち名前の変わる物の id → 新しい名前（断るなら refused）
function retitledBooks(
  catalog: CoreCatalog,
  source: RecordSource,
  staged: StagedArchive,
  books: StagedArchive["books"],
  changes: readonly RecordChange[],
): ReadonlyMap<string, string> | "refused" {
  const { root } = staged
  const before = staged.records.find(r => r.subject === root.subject && r.id === root.id)?.body
  const after = changes.find(c => c.subject === root.subject && c.id === root.id)?.record
  if (before === undefined || after === undefined || sameData(before, after)) return new Map()
  const written: Record<string, Record<string, unknown>> = {}
  for (const c of changes) written[c.subject] = { ...(written[c.subject] ?? {}), [c.id]: c.record }
  const retitles = importRetitles(catalog, overlaid(catalog, source, written), {
    subject: root.subject,
    id: root.id,
    before,
    after,
  } as FollowedChange)
  if ("refused" in retitles) return "refused"
  const titles = new Map<string, string>()
  for (const t of retitles) {
    const book = books.find(b => b.backyard === t.backyard && keyOf(b.workKey) === keyOf(t.key))
    if (book) titles.set(book.book, t.title)
  }
  return titles
}

// 印 mark のバックヤードの、空の行
const emptyBackyard = (mark: string) => ({ folderRole: "backyard", id: backyardIdOf(mark), backyard: mark, lineup: [] })
