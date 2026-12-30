// プロジェクトのインポートの下見: 読んだプロジェクトアーカイブ（staged）を、今の機能台帳と今の物（here）で確かめた結果。
// 入る物の数・今の定義に合わない物・入っていないプラグイン・元のレコードのほかに今の物と重なる id・元のレコードがほかのレコードとぶつかるフィールドを返す。
// アーカイブの中身は、元のレコードのアーカイブの範囲（core/archive.ts の archiveScope を、アーカイブの中身だけで組んだ物）と同じでなければならない
// （範囲の外の物を入れさせない）。インポートの書き込みも、書く前にこれで確かめ直す

import { type ArchiveScope, archiveScope } from "./archive"
import { pageAssets, recordAssets } from "./assets"
import { checkBooks, unreadableCodeOf } from "./book-read"
import type { CoreCatalog } from "./core-catalog"
import type { FollowedChange } from "./def/follow-step"
import { rowsWithin } from "./entries"
import { backyardIdOf, type Folders, type Library, type WorkKey } from "./folders"
import { rawBooksOf, rowsById } from "./folders-unreadable"
import { boundEntryOf, boundRecordChanges, boundRemovals, importRetitles, withoutMissing } from "./mediator"
import { splitId } from "./names"
import { overlaid, type RecordSource, sourceOf } from "./record-source"
import { matchPageCopies, matchRecordVersions, REMOVED, type RecordChange, recordKeyOf, recordOfKey } from "./records"
import { sameData } from "./same"
import { unreadableOwners } from "./unreadable-owners"

// アーカイブの物は、常駐が 1 度だけ持つ。ここには id と、要る物だけを引く読み口を渡し、本文は少しずつ受けて確かめる
// （stagedRecords・stagedPages。全部の本文を一度に受けると、エンジンのメモリが本文の何倍も要る）。

// 読んだアーカイブのレコード 1 件（defVersion はレコードを書いた対象の定義の版。無ければ 1）
export interface StagedRow {
  subject: string
  id: string
  body: unknown
  defVersion?: number
}

// 確かめたレコード 1 件: 今の版に移し替えた（元のレコードなら、edits で直した）本文と、直す前の本文 before（元のレコードだけ）
export interface StagedRecord {
  body: unknown
  before?: unknown
  fits: boolean // 今の定義の形か
  outside: boolean // アーカイブに無いレコードを指すか（今の物にも無ければ、入れるときに外す）
}

// アーカイブの中身だけで決まる確かめの結果（確かめるごとの分を、常駐が足し合わせる）
export interface StagedFound {
  misfits: Readonly<Record<string, number>> // 今の定義に合わない物の種類（MisfitKind）→ 数
  missingPlugins: readonly string[]
}

// 読んで確かめたアーカイブ。source は、移し替えて直した後のレコードを引く
export interface StagedArchive {
  root: WorkKey
  rootBefore: unknown // 元のレコードの、edits で直す前の本文
  records: readonly WorkKey[]
  source: RecordSource
  outside: readonly WorkKey[] // アーカイブに無いレコードを指すレコード（StagedRecord の outside）
  books: readonly { backyard: string; workKey: WorkKey; book: string }[]
  pages: readonly string[]
  folders: readonly { id: string; body: unknown }[]
  counters: readonly string[] // 番号の区切り（レコードの id）
  assets: number
}

// 今の物: レコードの読み口・書庫のフォルダ・ページかフォルダの id が今在るか
export interface ImportHere {
  source: RecordSource
  library: Pick<Library, "folders">
  hasEntry(id: string): boolean
  hasRecord(subject: string, id: string): boolean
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

// 読んだレコード rows（アーカイブの一部）を 1 件ずつ、今の版に移し替え、元のレコード root なら edits で直して（元の種類の archive.edits に書いた物だけ）、
// 今の定義の形かを確かめる。inArchive は、レコードがアーカイブに在るか
export function stagedRecords(
  catalog: CoreCatalog,
  root: WorkKey,
  edits: Readonly<Record<string, string>>,
  rows: readonly StagedRow[],
  inArchive: (key: WorkKey) => boolean,
): { rows: StagedRecord[]; found: StagedFound } {
  const misfits: Record<string, number> = {}
  const missing = new Set<string>()
  const installed = installedOwners(catalog)
  const out = rows.map((r): StagedRecord => {
    const def = catalog.subjects.get(r.subject)
    const matched = matchedRecord(catalog, r)
    const isRoot = recordKeyOf(r) === recordKeyOf(root)
    const body = isRoot ? edited(matched.body, edits, def?.archive?.edits) : matched.body
    const staged = { body, ...(isRoot ? { before: matched.body } : {}) }
    if (def === undefined) for (const o of ownerOf(r.subject)) if (!installed.has(o)) missing.add(o)
    const read = def?.record.safeParse(body)
    const fits =
      def !== undefined &&
      matched.current &&
      read?.success === true &&
      (read.data as { id?: unknown }).id === r.id &&
      (def.check?.(body, catalog) ?? []).length === 0
    if (!fits) {
      misfits[r.subject] = (misfits[r.subject] ?? 0) + 1
      return { ...staged, fits, outside: false }
    }
    // 今の物が何も無いとして外してみて、変わる物だけが、アーカイブの外を指す
    const change = { subject: r.subject, id: r.id, record: body }
    const without = withoutMissing(catalog, NOTHING, { has: key => inArchive(recordOfKey(key)) }, change)
    return { ...staged, fits, outside: "wrongShape" in without || without.record !== body }
  })
  return { rows: out, found: { misfits, missingPlugins: [...missing] } }
}

const NOTHING = sourceOf({})

// 読んだレコード 1 件を、今の対象の定義の版に移し替え、ページの写し（対象の定義の pageCopies）も今の版にした本文。
// 今の版に移し替えられなければ（定義より新しい版の物・移し替えても合わない物）current が false
function matchedRecord(catalog: CoreCatalog, r: StagedRow): { body: unknown; current: boolean } {
  const def = catalog.subjects.get(r.subject)
  if (def === undefined) return { body: r.body, current: false }
  let body = r.body
  const defVersion = r.defVersion ?? 1
  if (defVersion !== (def.version ?? 1)) {
    const moved = matchRecordVersions(catalog, [{ subject: r.subject, id: r.id, record: body, defVersion }]).migrated[0]
    if (moved === undefined) return { body, current: false }
    body = moved.record
  }
  const copies = def.pageCopies ? matchPageCopies(catalog, def.id, { [r.id]: body }).migrated[0] : undefined
  return { body: copies === undefined ? body : copies.record, current: true }
}

// 読んだページ pages と、それを入れているブックとバインダの行 folders（1 冊か何冊かの全部）を、今のタイプの形と、今のブックの読み方で確かめる
export function stagedPages(
  catalog: CoreCatalog,
  pages: readonly { id: string; body: unknown }[],
  folders: readonly unknown[],
): StagedFound {
  const misfits: Record<string, number> = {}
  const missing = new Set<string>()
  const installed = installedOwners(catalog)
  const pageRows = pages.map(p => p.body)
  const pageOf = rowsById(pageRows)
  for (const p of pages) {
    const row = typeof p.body === "object" && p.body !== null ? p.body : undefined
    const code = row === undefined ? "W027" : unreadableCodeOf(catalog, row, false)
    if (code === null && (row as { id?: unknown }).id === p.id) continue
    misfits.page = (misfits.page ?? 0) + 1
    if (code === null) continue
    const unit = { kind: "page", code, row: p.body, outermost: false }
    for (const o of unreadableOwners(catalog, unit, id => pageOf.get(id))) if (!installed.has(o)) missing.add(o)
  }
  const bad = new Set(checkBooks(catalog, rawBooksOf(pageRows, folders)).warnings.map(w => w.params.book))
  if (bad.size > 0) misfits.book = bad.size
  return { misfits, missingPlugins: [...missing] }
}

// ブック books ごとの、中のページとフォルダ（ブックそれ自身も）の id。前のブックに在った物を持つブックは合わない（ページもフォルダも、入る所は 1 つ）。
// 合わないブックの rows は空にする（読み方の確かめ stagedPages に渡ると、同じブックをもう 1 度数える）
export function stagedBooks(staged: Pick<StagedArchive, "books" | "folders">): {
  rows: { pages: string[]; folders: string[] }[]
  found: StagedFound
} {
  const folders = Object.fromEntries(rowsById(staged.folders.map(f => f.body))) as unknown as Folders
  const seen = new Set<string>()
  let repeated = 0
  const rows = staged.books.map(b => {
    const within = rowsWithin(folders, b.book)
    const all = [...within.pages, ...within.folders]
    const again = all.some(id => seen.has(id))
    for (const id of all) seen.add(id)
    if (!again) return within
    repeated += 1
    return { pages: [], folders: [] }
  })
  return { rows, found: { misfits: repeated > 0 ? { book: repeated } : {}, missingPlugins: [] } }
}

// アセット assets のどれかを指す物のあるブックの題名（books の順。重ねない）: レコード records は結び付くエントリ（種類の boundEntry）を、
// ページ pages はそれ自身を、中に持つブック。どのブックにも無い物の分は無い。フォルダは、今の版の形にした本文
export function booksUsingAssets(
  catalog: CoreCatalog,
  staged: Pick<StagedArchive, "books" | "folders">,
  pointing: { records: readonly { subject: string; body: unknown }[]; pages: readonly { id: string; body: unknown }[] },
  assets: readonly string[],
): string[] {
  const wanted = new Set(assets)
  const uses = (got: { ids: readonly string[] }) => got.ids.some(id => wanted.has(id))
  const entries = new Set<unknown>()
  for (const { id, body } of pointing.pages) if (uses(pageAssets(catalog, body))) entries.add(id)
  for (const { subject, body } of pointing.records)
    if (uses(recordAssets(catalog, subject, body))) entries.add(boundEntryOf(catalog, subject, body))
  const folders = Object.fromEntries(rowsById(staged.folders.map(f => f.body))) as unknown as Folders
  const titles = staged.books.flatMap(({ book }) => {
    const within = rowsWithin(folders, book)
    const row = folders[book]
    const title = row && "title" in row ? row.title : undefined
    return title && [...within.pages, ...within.folders].some(id => entries.has(id)) ? [title] : []
  })
  return [...new Set(titles)]
}

// 下見 importPreview と、入れ替えるときの今の元のレコードのアーカイブの範囲 now（入れ替えでなければ無い）。found は、アーカイブの中身だけで決まる確かめの結果
export function importPreview(
  catalog: CoreCatalog,
  here: ImportHere,
  staged: StagedArchive,
  found: StagedFound,
): { preview: ImportPreview; now?: ArchiveScope } {
  const { root } = staged
  const misfits: Record<string, number> = { ...found.misfits }
  const misfit = (kind: MisfitKind) => {
    misfits[kind] = (misfits[kind] ?? 0) + 1
  }
  const rootDef = catalog.subjects.get(root.subject)
  const record = staged.source.byId(root.subject, root.id)
  if (rootDef?.archive === undefined || record === undefined) misfit("root")
  const counts: Record<string, number> = {}
  for (const r of staged.records) counts[r.subject] = (counts[r.subject] ?? 0) + 1
  // 今の物と重なる id（同じ id の元のレコードが在れば、今のその範囲の物は入れ替えで消えるので重ならない）
  const replaces = here.hasRecord(root.subject, root.id)
  const scope = replaces ? archiveScope(catalog, here.source, here.library, root) : undefined
  if (scope && "wrongShape" in scope) misfit("root")
  const now = scope && !("wrongShape" in scope) ? scope : undefined
  const nowRecords = new Set(now?.records.map(recordKeyOf))
  const nowEntries = new Set(now ? [...now.pages, ...now.folders] : [])
  const nowCounts: Record<string, number> = {}
  for (const r of now?.records ?? []) nowCounts[r.subject] = (nowCounts[r.subject] ?? 0) + 1
  let collisions = 0
  for (const r of staged.records)
    if (!nowRecords.has(recordKeyOf(r)) && here.hasRecord(r.subject, r.id)) collisions += 1
  for (const id of [...staged.pages, ...staged.folders.map(f => f.id)])
    if (!nowEntries.has(id) && here.hasEntry(id)) collisions += 1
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
    assets: staged.assets,
    misfits: Object.entries(misfits).map(([kind, count]) => ({ kind, count })),
    missingPlugins: [...found.missingPlugins].sort(),
    collisions,
    conflicts,
  }
  return { preview, ...(now ? { now } : {}) }
}

// レコード body の、直してよいフィールド fields だけを edits の値にした物
function edited(body: unknown, edits: Readonly<Record<string, string>>, fields: readonly string[] = []): unknown {
  if (typeof body !== "object" || body === null) return body
  const out: Record<string, unknown> = { ...(body as Record<string, unknown>) }
  for (const f of fields) if (edits[f] !== undefined) out[f] = edits[f]
  return out
}

// アーカイブの中身が、中身だけで組んだ元のレコードのアーカイブの範囲と同じか（範囲の外の物を入れさせない）と、番号がアーカイブのレコードを区切りに持つか
export function stagedScope(
  catalog: CoreCatalog,
  staged: Pick<StagedArchive, "root" | "records" | "source" | "books" | "pages" | "folders" | "counters">,
): StagedFound {
  const ids = new Set(staged.records.map(r => r.id))
  const counter = staged.counters.filter(scope => !ids.has(scope)).length
  const scope = scopeMismatch(catalog, staged)
  return { misfits: { ...(counter > 0 ? { counter } : {}), ...(scope > 0 ? { scope } : {}) }, missingPlugins: [] }
}

// アーカイブの中身と、中身だけで組んだ元のレコードのアーカイブの範囲の、食い違う物の数
function scopeMismatch(
  catalog: CoreCatalog,
  staged: Pick<StagedArchive, "root" | "records" | "source" | "books" | "pages" | "folders">,
): number {
  if (staged.source.byId(staged.root.subject, staged.root.id) === undefined) return 0 // 元のレコードが無いことは、下見が出す
  const folders: Record<string, unknown> = Object.fromEntries(rowsById(staged.folders.map(f => f.body)))
  // バックヤードの並びは、アーカイブのブックの並びから組む
  for (const b of staged.books) {
    const id = backyardIdOf(b.backyard)
    const row = (folders[id] ?? emptyBackyard(b.backyard)) as { lineup: unknown[] }
    folders[id] = row
    row.lineup.push({ kind: "book", id: b.book, workKey: b.workKey })
  }
  const scope = archiveScope(catalog, staged.source, { folders: folders as unknown as Folders }, staged.root)
  if ("wrongShape" in scope) return 1
  const diff = (a: Iterable<string>, b: Iterable<string>) => {
    const [x, y] = [new Set(a), new Set(b)]
    return [...x].filter(k => !y.has(k)).length + [...y].filter(k => !x.has(k)).length
  }
  return (
    diff(scope.records.map(recordKeyOf), staged.records.map(recordKeyOf)) +
    diff(
      scope.books.map(b => b.book),
      staged.books.map(b => b.book),
    ) +
    diff(scope.pages, staged.pages) +
    diff(
      scope.folders,
      staged.folders.map(f => f.id),
    )
  )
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

// インポートで書く物のうち、アーカイブの本文のまま入れるのでない物: 直したか消すレコード（消す物は REMOVED）・消すページ・直したか消すフォルダとバックヤード
// （消す物は row が無い）と、入れない物 leftOut・変わったブックの id。アーカイブのほかの物は、常駐がそのまま入れる
export interface ImportWrites {
  records: readonly RecordChange[]
  gonePages: readonly string[]
  folders: readonly { id: string; row?: unknown }[]
  leftOut: { pages: readonly string[]; folders: readonly string[] }
  books: readonly string[]
}

// 確かめたアーカイブ staged を今の物 here に入れるのに書く物と、入れ替えるときの今の範囲 now。replace は利用者が入れ替えると決めたか。
// 下見で入れられない・入れ替えの在る無しが replace と違えば not-importable。
// 入れ替えは今の範囲との差で書く（ファイルに無い物を消し、それが消えて変わる範囲の外のレコードも同じ書き込みで直す。消えた先の片付け）。
// ファイルの物が、ファイルにもここにも無いレコードを指していれば、それが消えたときと同じに外す（この matomezu に無いワークルームの担当など）
export function importWrites(
  catalog: CoreCatalog,
  here: ImportHere,
  staged: StagedArchive,
  found: StagedFound,
  replace: boolean,
): { writes: ImportWrites; now?: ArchiveScope } | "not-importable" {
  const { preview, now = { records: [], books: [], pages: [], folders: [] } } = importPreview(
    catalog,
    here,
    staged,
    found,
  )
  if (!importable(preview) || preview.replaces !== replace) return "not-importable"
  const kept = new Set(staged.records.map(recordKeyOf)) // 入れるレコード（外して消える物は抜く）
  // ファイルにもここにも無いレコードを指す物を外す（外して消える物は消す物に回す）
  const changed = new Map<string, RecordChange>()
  const removed: RecordChange[] = []
  const droppedKeys = new Set<string>()
  for (const k of staged.outside) {
    const c = { subject: k.subject, id: k.id, record: staged.source.byId(k.subject, k.id) }
    const next = withoutMissing(catalog, here.source, kept, c)
    if ("wrongShape" in next) return "not-importable"
    if (next.record === REMOVED) {
      kept.delete(recordKeyOf(k))
      droppedKeys.add(recordKeyOf(k))
      removed.push({ ...c, record: REMOVED })
    } else if (next.record !== c.record) changed.set(recordKeyOf(k), { ...c, record: next.record })
  }
  // 外して消えたレコードのブックと、その中の物は入れない
  const stagedFolderRows = Object.fromEntries(rowsById(staged.folders.map(f => f.body))) as unknown as Folders
  const books = staged.books.filter(b => !droppedKeys.has(recordKeyOf(b.workKey)))
  const leftOut = { pages: new Set<string>(), folders: new Set<string>() }
  for (const b of staged.books) {
    if (!droppedKeys.has(recordKeyOf(b.workKey))) continue
    const within = rowsWithin(stagedFolderRows, b.book)
    for (const id of within.pages) leftOut.pages.add(id)
    for (const id of within.folders) leftOut.folders.add(id)
  }
  for (const k of now.records)
    if (!kept.has(recordKeyOf(k)) && !droppedKeys.has(recordKeyOf(k))) removed.push({ ...k, record: REMOVED })
  // 行: ファイルの物を置き、今の範囲のうちファイルに無い物を消す
  const keptPages = new Set(staged.pages.filter(id => !leftOut.pages.has(id)))
  const keptFolders = new Set(staged.folders.flatMap(f => (leftOut.folders.has(f.id) ? [] : [f.id])))
  const gonePages = now.pages.filter(id => !keptPages.has(id))
  const goneFolders = now.folders.filter(id => !keptFolders.has(id))
  // 消えた先の片付け: 消すレコード・消す行に結び付くレコードと、それらで変わる物（ファイルの物と、範囲の外の物）を 1 度に
  const removedKeys = new Set(removed.map(recordKeyOf))
  for (const c of boundRemovals(catalog, here.source, [...gonePages, ...goneFolders]))
    if (!kept.has(recordKeyOf(c)) && !removedKeys.has(recordKeyOf(c))) {
      removed.push(c)
      removedKeys.add(recordKeyOf(c))
    }
  const changes = [...changed.values(), ...removed]
  const source = stagedOver(here.source, staged)
  const bound = boundRecordChanges(catalog, source, changes)
  if ("wrongShape" in bound) return "not-importable"
  const out = new Map(changes.map(c => [recordKeyOf(c), c]))
  for (const c of bound.changes) if (out.get(recordKeyOf(c))?.record !== REMOVED) out.set(recordKeyOf(c), c)
  // 元のレコードを直したら、それで名前が変わるブックの名前を直す（フォローステップの onImport）
  const titles = retitledBooks(catalog, source, staged, books, out)
  if (titles === "refused") return "not-importable"
  // バックヤードの並び: 入れ替えで消えるブックを外し、ファイルのブックを（在れば同じ所に）置く
  const goneBooks = new Set(now.books.map(b => b.book))
  for (const b of books) goneBooks.delete(b.book)
  const backyards = new Map<string, { row: BackyardRow; has: Set<string> }>()
  for (const b of [...now.books, ...books]) {
    const id = backyardIdOf(b.backyard)
    if (backyards.has(id)) continue
    const was = here.library.folders[id] as unknown as BackyardRow | undefined
    const row = was
      ? { ...was, lineup: was.lineup.filter(r => !goneBooks.has(r.id)) }
      : (emptyBackyard(b.backyard) as BackyardRow)
    backyards.set(id, { row, has: new Set(row.lineup.map(r => r.id)) })
  }
  for (const b of books) {
    const yard = backyards.get(backyardIdOf(b.backyard))
    if (!yard || yard.has.has(b.book)) continue
    yard.has.add(b.book)
    yard.row.lineup.push({ kind: "book", id: b.book, workKey: b.workKey })
  }
  return {
    writes: {
      records: [...out.values()],
      gonePages,
      folders: [
        ...staged.folders.flatMap(f => {
          const title = titles.get(f.id)
          return title === undefined ? [] : [{ id: f.id, row: { ...(f.body as object), title } }]
        }),
        ...goneFolders.map(id => ({ id })),
        ...[...backyards.values()].map(({ row }) => ({ id: row.id, row })),
      ],
      leftOut: { pages: [...leftOut.pages], folders: [...leftOut.folders] },
      books: [...new Set([...books.map(b => b.book), ...goneBooks])],
    },
    now,
  }
}

type BackyardRow = { id: string; lineup: { kind: "book"; id: string; workKey: WorkKey }[] }

// 今の物 here に、アーカイブのレコードを重ねた読み口（同じ種類と id の物は、アーカイブの物）
function stagedOver(here: RecordSource, staged: Pick<StagedArchive, "records" | "source">): RecordSource {
  const keys = new Set(staged.records.map(recordKeyOf))
  return {
    byId: (subject, id) => (keys.has(recordKeyOf({ subject, id })) ? staged.source : here).byId(subject, id),
    candidates: (subject, where) => ({
      ...Object.fromEntries(
        Object.entries(here.candidates(subject, where)).filter(([id]) => !keys.has(recordKeyOf({ subject, id }))),
      ),
      ...staged.source.candidates(subject, where),
    }),
  }
}

// 書くレコード changes（種類と id → 変わり）で元のレコードがファイルの値から変わったとき、入れるブック books のうち名前の変わる物の id → 新しい名前（断るなら refused）。
// source は、今の物にアーカイブのレコードを重ねた読み口
function retitledBooks(
  catalog: CoreCatalog,
  source: RecordSource,
  staged: StagedArchive,
  books: StagedArchive["books"],
  changes: ReadonlyMap<string, RecordChange>,
): ReadonlyMap<string, string> | "refused" {
  const { root, rootBefore: before } = staged
  const change = changes.get(recordKeyOf(root))
  const after = change === undefined ? staged.source.byId(root.subject, root.id) : change.record
  if (before === undefined || after === undefined || sameData(before, after)) return new Map()
  const written: Record<string, Record<string, unknown>> = {}
  for (const c of changes.values()) {
    const table = written[c.subject] ?? {}
    written[c.subject] = table
    table[c.id] = c.record
  }
  const retitles = importRetitles(catalog, overlaid(catalog, source, written), {
    subject: root.subject,
    id: root.id,
    before,
    after,
  } as FollowedChange)
  if ("refused" in retitles) return "refused"
  const byKey = new Map(books.map(b => [`${b.backyard}\n${recordKeyOf(b.workKey)}`, b.book]))
  const titles = new Map<string, string>()
  for (const t of retitles) {
    const book = byKey.get(`${t.backyard}\n${recordKeyOf(t.key)}`)
    if (book !== undefined) titles.set(book, t.title)
  }
  return titles
}

// 印 mark のバックヤードの、空の行
const emptyBackyard = (mark: string) => ({ folderRole: "backyard", id: backyardIdOf(mark), backyard: mark, lineup: [] })
