// ブックを id ごとに持つ値（書庫から組んだブック）

import { findPage, foundPage, NO_PAGE } from "./book"
import { isHiddenPage, type Library, type PageMeta } from "./folders"
import { libraryOf } from "./folders-books"
import {
  inTrash,
  NO_OUTERMOST,
  type Outermost,
  openableBookMetaIn,
  outermostOf,
  outsideBinderIn,
  outsideBinderMetaIn,
  outsidePageIn,
  outsidePageMetaIn,
} from "./folders-tree"
import type { ItemPage } from "./placed"
import type { Book } from "./schema/book"

export type Books = Readonly<Record<string, Book>>

// 開けるブックの一覧 books と、ページとフォルダの表（ブックの外のページは、表から引く）
export interface LibraryAndBooks extends Library {
  books: Books
}

// id のページを、ステージで開ける所から引く: そのページと、それを開くステージエントリ（ブックの中ならそのブック、ブックの外のバインダの中ならそのバインダ、
// ブックの外のページ 1 枚ならそのページ自身）。ゴミ箱の中・読めない物・無いページ・隠しページは undefined
export function openablePage(from: LibraryAndBooks, id: string): { outermost: Outermost; page: ItemPage } | undefined {
  const outermost = outermostOf(from, id)
  if (outermost === NO_OUTERMOST || isHiddenPage(from.pages[id])) return undefined
  const book = outermost.kind === "book" ? from.books[outermost.id] : undefined
  const page =
    outermost.kind === "book"
      ? book && foundPage(findPage(book, id))
      : outermost.kind === "page"
        ? outsidePageIn(from, id)
        : outsideBinderIn(from, outermost.id)?.lineup.find(p => p.id === id)
  return page && { outermost, page }
}

// openablePage と同じ決まりで、ページメタを引く（中身を持っていない物も。開くのは、これで足りる）
export function openablePageMeta(from: Library, id: string): { outermost: Outermost; page: PageMeta } | undefined {
  const outermost = outermostOf(from, id)
  if (outermost === NO_OUTERMOST || isHiddenPage(from.pages[id])) return undefined
  const book = outermost.kind === "book" ? openableBookMetaIn(from, outermost.id) : undefined
  const found = book ? findPage(book, id) : NO_PAGE
  const page =
    outermost.kind === "book"
      ? found === NO_PAGE
        ? undefined
        : found.page
      : outermost.kind === "page"
        ? outsidePageMetaIn(from, id)
        : outsideBinderMetaIn(from, outermost.id)?.lineup.find(p => p.id === id)
  return page && { outermost, page }
}

// 書庫 library のブックを、開けるブックと、ゴミ箱かその中のブックに分ける
export function splitTrash(library: Library): { books: Books; trash: Books } {
  const books: Record<string, Book> = {}
  const trash: Record<string, Book> = {}
  for (const b of Object.values(libraryOf(library))) (inTrash(library.folders, b.id) ? trash : books)[b.id] = b
  return { books, trash }
}
