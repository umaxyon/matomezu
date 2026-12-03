// バックヤードのブックを変える: バックヤード backyard の、workKey のブック（無ければ名前を付けて同じ書き込みで作る）を変えた書庫。
// ワーカーブック（tickets-history）と、ほかのビルトインプラグインのバックヤードのブックが使う。空のブックは作らない
import type { ActionContext } from "../../../core/def/action"
import { backyardBookOf } from "../../../core/entries"
import type { Library, WorkKey } from "../../../core/folders"
import { bookOf } from "../../../core/folders-books"
import type { Book } from "../../../core/schema/book"
import { CANNOT_WRITE, type NotWritten } from "../pages/page-add"
import { placedInBackyard } from "../participant/placed-in-backyard"
import { withBook } from "../utils/with-book"

// バックヤードのブックを変える edit: ブック book を変えたブックと、アクションに返す結果（変えられなければ、わけか CANNOT_WRITE）
export type BackyardBookEdit<R> = (book: Book) => { book: Book; result: R } | NotWritten | typeof CANNOT_WRITE

// 書庫 library の、バックヤード backyard の workKey のブック（無ければ名前 title で作る）を edit で変えた書庫と、そのブックの id と edit の結果
// （edit が断ればそのわけか CANNOT_WRITE。作るブックが空・バックヤードに置けなければ CANNOT_WRITE）
export function withBackyardBook<R>(
  library: Library,
  backyard: string,
  workKey: WorkKey,
  title: string,
  ctx: Pick<ActionContext, "newId">,
  edit: BackyardBookEdit<R>,
): { next: Library; book: string; result: R } | NotWritten | typeof CANNOT_WRITE {
  const found = backyardBookOf(library, backyard, workKey)
  const book: Book | undefined = found ? bookOf(library, found) : { id: ctx.newId(), title, lineup: [] }
  if (!book || (!found && (book.id in library.folders || book.id in library.pages))) return CANNOT_WRITE
  const made = edit(book)
  if (made === CANNOT_WRITE || "declined" in made) return made
  if (!found && made.book.lineup.length === 0) return CANNOT_WRITE
  const added = withBook(library, made.book)
  const next = found ? added : placedInBackyard(added, book.id, backyard, workKey)
  if (typeof next === "string") return CANNOT_WRITE
  return { next, book: book.id, result: made.result }
}
