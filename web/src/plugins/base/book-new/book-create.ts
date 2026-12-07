// ブックを作る: 名前だけを決めた、ページの無いブックを、書庫に足す（ブックはタイプを持たない。タイプはページが持つ）。
// 最初のページも一緒に作れる（page。page-add と同じ引数。1 回のアクションで、ブックとページを作る）。置くフォルダは into（言わなければ、日付フォルダ。library/date-folder.ts）の、
// at が first なら先頭（書庫ホームではシステムフォルダの後）、last なら末尾（言わなければ先頭。新しい物が前に並ぶ。画面から作るときは last を渡して末尾に置く）
import { z } from "zod"
import type { LibraryTargets } from "../../../core/def/permission-scope"
import { TOP_FOLDERS } from "../../../core/folders"
import { pinnedCount } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import type { Book } from "../../../core/schema/book"
import { kit } from "../kit"
import { withDateFolder } from "../library/date-folder"
import { holdsEntries, placeDeclined } from "../library/entries"
import { NEW_PAGE_ARGS, type NewPageResult, newPageIdShape, PAGE_ADD } from "../pages/page-add"
import { WRITE_IN_WORKER_BOOK } from "../participant/worker-page-add"
import { isMoveRefusal, placedEntry } from "../utils/placed-entry"
import { delegatedDeclined } from "../utils/refusal"
import { withBook } from "../utils/with-book"

const ARGS = z.strictObject({
  title: z.string().trim().min(1),
  into: idRef(z.string().min(1)).optional(), // 置くフォルダ（書庫ホームかフォルダ。言わなければ、日付フォルダ）
  page: NEW_PAGE_ARGS.optional(), // 最初のページ（page-add と同じ引数）
  at: z.enum(["first", "last"]).optional(), // フォルダの並びの先頭か末尾か（言わなければ先頭）
})

export const BOOK_CREATE = kit.defineAction({
  id: "book-create",
  aiDescription: `${WRITE_IN_WORKER_BOOK} Create a book: title is its name, into the id of the folder to put it in (see read_folder; without it, the folder named today's date (YYYY-MM-DD) in the documents folder, made when missing), and at where in it: first (the default; in the library home, after its system folders) or last. A book has no type and starts with no pages; page (the same arguments as page-add) makes its first page with it, in this one call. Returns the new book's id, into (the id of the folder it was put in), and page: what page-add returns for the first page (when page is given). Refused when the first page cannot be made (as page-add refuses, and for a page type that leaves page-add out), and (title-taken) when that folder already has an entry with the same title.`,
  title: "New book",
  target: "library",
  permissionScope: (args: { into?: string }): LibraryTargets => ({
    books: [],
    // 入れるフォルダを言わなければ、置き場所では問わない（日付フォルダに入る）
    creates: [{ kind: "book", ...(args.into === undefined ? {} : { into: args.into }) }],
  }),
  args: ARGS,
  argsShapeFor: (args, catalog) =>
    z.object({ page: newPageIdShape(catalog, (args as { page?: unknown }).page).optional() }),
  run: (library, args, ctx) => {
    const empty: Book = { id: ctx.newId(), title: args.title, lineup: [] }
    if (empty.id in library.folders || empty.id in library.pages)
      return { declined: `the new book's id ${idInText(empty.id)} is in the library already` }
    // 最初のページは、page-add をアクションデリゲートで行う（タイプが page-add を外していれば作れない）
    const opening = args.page === undefined ? null : ctx.delegate.perform(empty, PAGE_ADD.id, args.page)
    if (opening && !opening.ok) return delegatedDeclined(opening, PAGE_ADD.id)
    const made = opening && { book: opening.next, result: opening.result as NewPageResult }
    // 日付フォルダの id は、ブックとページの id の後に、いつも引く（日付フォルダがもう在っても、振る id の順が変わらない）
    const placed =
      args.into === undefined ? withDateFolder(library, ctx.today, ctx.newId()) : { library, folder: args.into }
    if (!placed)
      return { declined: "into: not given, and there is no documents folder to make the folder of today's date in" }
    const into = placed.folder
    const result: { book: string; into: string; page?: NewPageResult } = {
      book: empty.id,
      into,
      ...(made ? { page: made.result } : {}),
    }
    const added = withBook(placed.library, made?.book ?? empty)
    if (!holdsEntries(added.folders, into))
      return { declined: `into: ${idInText(into)} is not the library home or a folder outside the trash` }
    // 書庫ホームの先頭は、先頭に並ぶシステムフォルダの後
    const first = into === TOP_FOLDERS.home.id ? pinnedCount(added.folders) : 0
    const next = placedEntry(added, { kind: "book", id: empty.id }, into, args.at === "last" ? undefined : first)
    return isMoveRefusal(next) ? placeDeclined(next, empty.id, into) : { next, result }
  },
})
