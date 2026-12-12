// アーカイブの範囲: 元のレコードと、それを完全に消すと同じ書き込みで一緒に消える物（消えた先の片付けで消えるレコード・バックヤードのブックとその中の物・
// 消えるページとフォルダに結び付くレコード）。プロジェクトのエクスポートが、書き出す物をこれで決める。アノテーションと、値を直されるだけのレコードは入れない

import type { CoreCatalog } from "./core-catalog"
import { rowsWithin } from "./entries"
import { backyardIdOf, type Library, type WorkKey } from "./folders"
import { backyardRemovals, boundRecordChanges, entryGoneChanges } from "./mediator"
import type { RecordSource } from "./record-source"
import { REMOVED, type RecordChange } from "./records"

export interface ArchiveScope {
  // 入るレコード（元のレコードが先）
  records: readonly WorkKey[]
  // 入るバックヤードのブック: 印 backyard・並びの workKey・ブックの id
  books: readonly { backyard: string; workKey: WorkKey; book: string }[]
  // 入るブックの中のページとフォルダ（ブックそれ自身の行も folders に入る）の id
  pages: readonly string[]
  folders: readonly string[]
}

const keyOf = (c: WorkKey) => `${c.subject}\n${c.id}`

// 種類 subject の id のレコード root のアーカイブの範囲（読み口 source と書庫 library は今の物）。消えた先の片付けの形が種類の形に合わなければ、その種類の id を wrongShape に返す
export function archiveScope(
  catalog: CoreCatalog,
  source: RecordSource,
  library: Pick<Library, "folders">,
  root: WorkKey,
): ArchiveScope | { wrongShape: string } {
  const records = new Map<string, RecordChange>([[keyOf(root), { ...root, record: REMOVED }]])
  const books = new Map<string, ArchiveScope["books"][number]>()
  const pages = new Set<string>()
  const folders = new Set<string>()
  const bound = boundRecordChanges(catalog, source, [...records.values()])
  if ("wrongShape" in bound) return bound
  addRemoved(records, bound.changes)
  // perform と同じ順で 1 回ずつ: 消えるレコードのバックヤードのブックとその中の物、それに結び付くレコードと、それが消えて消えるレコード
  // （backyardRemovals は、渡した消えるレコードから消えた先の片付けを組み直すので、元のレコードだけを渡す。全部を渡すと、数の 2 乗の手間になる）
  for (const p of backyardRemovals(catalog, source, library, [{ ...root, record: REMOVED }])) {
    const book = bookOf(library, p.backyard, p.key)
    if (book === undefined || books.has(book)) continue
    books.set(book, { backyard: p.backyard, workKey: p.key, book })
    const within = rowsWithin(library.folders, book)
    for (const id of within.pages) pages.add(id)
    for (const id of within.folders) folders.add(id)
  }
  const more = entryGoneChanges(catalog, source, [...pages, ...folders])
  if ("wrongShape" in more) return more
  addRemoved(records, more.changes)
  return {
    records: [...records.values()].map(({ subject, id }) => ({ subject, id })),
    books: [...books.values()],
    pages: [...pages],
    folders: [...folders],
  }
}

// 消える変わりだけを、まだ無ければ足す
function addRemoved(into: Map<string, RecordChange>, changes: readonly RecordChange[]) {
  for (const c of changes) if (c.record === REMOVED && !into.has(keyOf(c))) into.set(keyOf(c), c)
}

// バックヤード backyard の並びで workKey key を持つブックの id
function bookOf(library: Pick<Library, "folders">, backyard: string, key: WorkKey): string | undefined {
  const row = library.folders[backyardIdOf(backyard)]
  if (row?.folderRole !== "backyard") return undefined
  return row.lineup.find(r => r.workKey.subject === key.subject && r.workKey.id === key.id)?.id
}
