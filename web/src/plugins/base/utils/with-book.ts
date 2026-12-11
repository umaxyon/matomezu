// 書庫の表に、ブックの値を置き直す

import { containedRefsOf, type Folder, type Folders, type Library } from "../../../core/folders"
import { recordsOf } from "../../../core/folders-books"
import { sameData } from "../../../core/same"
import type { Book } from "../../../core/schema/book"

// ブックのフォルダ folder の下の、バインダとページの id（表に無い物の id も）
function rowIdsUnder(folders: Folders, folder: Folder): { folders: string[]; pages: string[] } {
  const out = { folders: [] as string[], pages: [] as string[] }
  for (const r of folder.lineup) {
    if (r.kind === "page") out.pages.push(r.id)
    if (r.kind !== "binder") continue
    out.folders.push(r.id)
    const binder = folders[r.id]
    if (binder?.folderRole === "binder") out.pages.push(...containedRefsOf(binder).map(p => p.id))
  }
  return out
}

// 書庫 library から、id のブックのフォルダと、その下のバインダとページを外した書庫（ブックのフォルダが無ければ library のまま。入れているフォルダの並びは変えない）
export function withoutBook(library: Library, id: string): Library {
  const folder = library.folders[id]
  if (folder?.folderRole !== "book") return library
  const under = rowIdsUnder(library.folders, folder)
  const gone = new Set([id, ...under.folders])
  const pages = new Set(under.pages)
  return {
    pages: Object.fromEntries(Object.entries(library.pages).filter(([p]) => !pages.has(p))),
    folders: Object.fromEntries(Object.entries(library.folders).filter(([f]) => !gone.has(f))),
  }
}

// 書庫 library に、ブックの値 book を置いた書庫: 同じ id のブックが在れば置き換え（前に持っていて book に無いバインダとページは外す）、無ければ足す
// （入れるフォルダの並びには足さない）。中身の同じ行は、前の値のまま残す
export function withBook(library: Library, book: Book): Library {
  const rows = recordsOf(book)
  const base = withoutBook(library, book.id)
  const kept = <T>(was: T | undefined, now: T): T => (was !== undefined && sameData(was, now) ? was : now)
  const pages = { ...base.pages }
  for (const p of rows.pages) pages[p.id] = kept(library.pages[p.id], p)
  const folders = { ...base.folders }
  for (const f of rows.folders) folders[f.id] = kept(library.folders[f.id], f)
  return { pages, folders }
}
