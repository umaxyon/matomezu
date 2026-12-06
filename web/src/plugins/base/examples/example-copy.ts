// 作例を写す: アクション example-copy。作例を利用者の言語で組んだページを、中の id を振り直して、日付フォルダ（library/date-folder.ts）の末尾に、ブックの外のページとして置く
// （バインダにまとまるタイプは、そのページだけの新しいバインダに入れる。名前はページと同じ）。
// 名前は作例の名前（日付フォルダのほかの物と重なれば番号を付ける）。写せるのは page-add を使わせるタイプの作例だけ（page-create と同じに、ブックの外に作る前に問う）
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { ANY_PAGE_TYPE } from "../../../core/def/action"
import { CREATES_NOTHING } from "../../../core/def/permission-scope"
import { freeTitle, titlesIn } from "../../../core/entry-titles"
import { idInText } from "../../../core/id-in-text"
import { inspect } from "../../../core/inspect"
import type { AnyPage, LineupEntry } from "../../../core/schema/book"
import { kit } from "../kit"
import { withDateFolder } from "../library/date-folder"
import { placeDeclined } from "../library/entries"
import { placedMade } from "../library/moves"
import { PAGE_ADD } from "../pages/page-add"
import { renewedIds } from "../utils/ids"
import { isMoveRefusal } from "../utils/placed-entry"
import { delegatedDeclined } from "../utils/refusal"
import { examplePage, examplesOf } from "./examples"

const ARGS = z.strictObject({ example: z.string().min(1) })

export const EXAMPLE_COPY = kit.defineAction({
  id: "example-copy",
  aiDescription:
    "Copy an example (its id, as a page type lists in actions) into the library, as a page of its own outside books (in a new binder of its own, for a page type whose pages go in a binder): it goes at the end of the folder named today's date (YYYY-MM-DD) in the documents folder, made when missing, in the user's language and with new ids, named as the example (with a number when that folder has an entry of that title). Change the copy as you like; the example stays as it is. Returns page (the new page's id), folder (the id of the folder it was put in) and, for a page in a new binder, binder (its id). Refused for an example that does not exist, and (not-allowed) for a page type that leaves page-add out.",
  title: "Copy example",
  target: "library",
  // 作るページのタイプは作例から決まる（無い作例なら、どれかのタイプ。行うときに断る）。入れる先は今日の日付フォルダで、引数では言えないので置き場所では問わない
  permissionScope: (args: { example: string }, catalog: CoreCatalog) => ({
    books: [],
    pages: [{ creates: examplesOf(catalog).find(e => e.def.id === args.example)?.type ?? ANY_PAGE_TYPE }],
    creates: CREATES_NOTHING,
  }),
  args: ARGS,
  run: (library, args, ctx) => {
    const example = examplesOf(ctx.catalog).find(e => e.def.id === args.example)
    if (!example) return { declined: `example: there is no example ${idInText(args.example)}` }
    if (inspect(ctx.catalog, { kind: "type", action: PAGE_ADD.id, type: example.type }).value !== true)
      return delegatedDeclined({ ok: false, reason: "not-allowed" }, PAGE_ADD.id)
    const { id: _id, ...content } = examplePage(ctx.catalog, example, ctx.lang)
    const renewed = renewedIds(examplePage(ctx.catalog, example, ctx.lang), content, ctx.newId)
    // 日付フォルダの id は、ページ（とバインダ）の id の後に、いつも引く（日付フォルダがもう在っても、振る id の順が変わらない）
    const id = ctx.newId()
    const grouped = ctx.catalog.pageTypes.get(example.type)?.grouping === "binder"
    const binder = grouped ? ctx.newId() : undefined
    const placed = withDateFolder(library, ctx.today, ctx.newId())
    const holder = placed?.library.folders[placed.folder]
    if (!placed || holder?.folderRole !== "folder")
      return { declined: "there is no documents folder to make the folder of today's date in" }
    const title = freeTitle(content.title, titlesIn(placed.library, holder, ctx.naming))
    const page = { ...renewed, id, title } as unknown as AnyPage
    const entry: LineupEntry =
      binder === undefined ? page : { kind: "binder", id: binder, title, pageType: example.type, lineup: [page] }
    const next = placedMade(placed.library, entry, placed.folder)
    return isMoveRefusal(next)
      ? placeDeclined(next, entry.id, placed.folder)
      : { next, result: { page: id, folder: placed.folder, ...(binder === undefined ? {} : { binder }) } }
  },
})
