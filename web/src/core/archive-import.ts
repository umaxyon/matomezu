// プロジェクトのインポートの下見: 読んだプロジェクトアーカイブ（staged）を、今の機能台帳と今の物（here）で確かめた結果。
// 入る物の数・今の定義に合わない物・入っていないプラグイン・元のレコードのほかに今の物と重なる id・元のレコードがほかのレコードとぶつかるフィールドを返す。
// アーカイブの中身は、元のレコードのアーカイブの範囲（core/archive.ts の archiveScope を、アーカイブの中身だけで組んだ物）と同じでなければならない
// （範囲の外の物を入れさせない）。インポートの書き込みも、書く前にこれで確かめ直す

import { archiveScope } from "./archive"
import { checkBooks, unreadableCodeOf } from "./book-read"
import type { CoreCatalog } from "./core-catalog"
import { backyardIdOf, type Folders, type Library, type WorkKey } from "./folders"
import { rawBooksOf, rowsById } from "./folders-unreadable"
import { splitId } from "./names"
import { type Condition, keyValuesOf } from "./record-keys"
import type { RecordSource } from "./record-source"
import { unreadableOwners } from "./unreadable-owners"

// 読んだアーカイブ（zip の archive.json と manifest.json の元のレコード）
export interface StagedArchive {
  root: WorkKey
  records: readonly { subject: string; id: string; body: unknown }[]
  books: readonly { backyard: string; workKey: WorkKey; book: string }[]
  pages: readonly { id: string; body: unknown }[]
  folders: readonly { id: string; body: unknown }[]
  counters: readonly { subject: string; scope: string; next: number }[]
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
  books: number
  pages: number
  misfits: readonly { kind: MisfitKind; count: number }[] // 今の定義に合わない物（1 つでもあれば入れない）
  missingPlugins: readonly string[] // アーカイブの物の定義を持つのに、入っていないプラグインの id
  collisions: number // 元のレコードのアーカイブの範囲の外で、今の物と id が重なる物の数
  conflicts: readonly string[] // 元のレコードが、今のほかのレコードとぶつかるフィールドの名前（元の種類の archive.conflicts）
}

// 下見で入れてよいか
export const importable = (p: ImportPreview): boolean =>
  p.misfits.length === 0 && p.missingPlugins.length === 0 && p.collisions === 0 && p.conflicts.length === 0

const keyOf = (k: WorkKey) => `${k.subject}\n${k.id}`

// アーカイブ staged を、元のレコードのフィールドを edits で直して（元の種類の archive.edits に書いた物だけ）、今の物 here で確かめる
export function importPreview(
  catalog: CoreCatalog,
  here: ImportHere,
  staged: StagedArchive,
  edits: Readonly<Record<string, string>>,
): ImportPreview {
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
  return {
    root,
    record,
    replaces,
    counts,
    books: staged.books.length,
    pages: staged.pages.length,
    misfits: [...misfits].map(([kind, count]) => ({ kind, count })),
    missingPlugins: [...missing].sort(),
    collisions,
    conflicts,
  }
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
    const row = (folders[id] ?? { folderRole: "backyard", id, backyard: b.backyard, lineup: [] }) as {
      lineup: unknown[]
    }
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
