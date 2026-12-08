// バックヤードのブックを、作業のキーで読む・変える。変えるのは、バックヤード backyard の、workKey のブック（無ければ名前を付けて同じ書き込みで作る）を変えた書庫。
// ワーカーブック（tickets-history）と、ほかのビルトインプラグインのバックヤードのブックが使う。空のブックは作らない

import { pagesOf } from "../../../core/book"
import type { ActionContext } from "../../../core/def/action"
import { backyardBookOf, backyardEntryOf, NO_BACKYARD_ENTRY } from "../../../core/entries"
import type { BackyardEntry, Library, PageMeta, WorkKey } from "../../../core/folders"
import { bookMetaOf, bookOf } from "../../../core/folders-books"
import { idInText } from "../../../core/id-in-text"
import type { Book } from "../../../core/schema/book"
import { NO_BOOK } from "../../../store/commands/def"
import type { NotWritten } from "../pages/page-add"
import { placedInBackyard } from "../participant/placed-in-backyard"
import { withBook } from "../utils/with-book"

// 書庫 library で、ブック book がバックヤードに直に在れば、そのバックヤードの印と workKey（無ければ NO_BACKYARD_ENTRY）
export const backyardEntryIn = (
  library: Pick<Library, "folders">,
  book: string,
): BackyardEntry | typeof NO_BACKYARD_ENTRY => backyardEntryOf(library.folders, book) ?? NO_BACKYARD_ENTRY

// 書庫 library の、バックヤード backyard の workKey のブックのページメタ（バインダの中も。中身を持っていなくても読む。ブックが無ければ空）
export function backyardPageMetasIn(library: Library, backyard: string, workKey: WorkKey): readonly PageMeta[] {
  const id = backyardBookOf(library, backyard, workKey)
  const meta = id === undefined ? undefined : bookMetaOf(library, id)
  return meta ? pagesOf(meta) : []
}

// 書庫 library の、バックヤード backyard の workKey のブック（無い・中身を持っていなければ NO_BOOK）
export function backyardBookIn(library: Library, backyard: string, workKey: WorkKey): Book | typeof NO_BOOK {
  const found = backyardBookOf(library, backyard, workKey)
  return (found === undefined ? undefined : bookOf(library, found)) ?? NO_BOOK
}

// バックヤードのブックを変える edit: ブック book を変えたブックと、アクションに返す結果（変えられなければ、わけ）
export type BackyardBookEdit<R> = (book: Book) => { book: Book; result: R } | NotWritten

// 書庫 library の、バックヤード backyard の workKey のブック（無ければ名前 title で作る）を edit で変えた書庫と、そのブックの id と edit の結果
// （edit が断ればそのわけ。在るブックを読めない・作るブックの id がもう在る・作るブックが空・バックヤードに置けなければ、そのわけ）
export function withBackyardBook<R>(
  library: Library,
  backyard: string,
  workKey: WorkKey,
  title: string,
  ctx: Pick<ActionContext, "newId">,
  edit: BackyardBookEdit<R>,
): { next: Library; book: string; result: R } | NotWritten {
  const found = backyardBookOf(library, backyard, workKey)
  const there = found ? bookOf(library, found) : undefined
  if (found && !there) return { declined: `the book ${idInText(found)} in the backyard ${backyard} cannot be read` }
  const book: Book = there ?? { id: ctx.newId(), title, lineup: [] }
  if (!found && (book.id in library.folders || book.id in library.pages))
    return { declined: `the new book's id ${idInText(book.id)} is in the library already` }
  const made = edit(book)
  if ("declined" in made) return made
  if (!found && made.book.lineup.length === 0)
    return {
      declined: `nothing was written in the new book of the backyard ${backyard}, and an empty book is not made`,
    }
  const added = withBook(library, made.book)
  const next = found ? added : placedInBackyard(added, book.id, backyard, workKey)
  if (typeof next === "string") return notPlacedInBackyard(next, book.id, backyard)
  return { next, book: book.id, result: made.result }
}

// 作ったブック book をバックヤード backyard に置けない訳 why（placedInBackyard の答え）の断り
function notPlacedInBackyard(
  why: "no-entry" | "no-folder" | "work-key-taken",
  book: string,
  backyard: string,
): NotWritten {
  switch (why) {
    case "no-entry":
      return {
        declined: `the new book ${idInText(book)} is not a book outside the folders, so it is not put in the backyard ${backyard}`,
      }
    case "no-folder":
      return { declined: `there is no backyard ${backyard} in the library` }
    case "work-key-taken":
      return { declined: `the backyard ${backyard} has a book for that work already` }
  }
}
