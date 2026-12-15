// 作例を写す: アクション example-copy。作例を利用者の言語で組んだページを、中の id を振り直して、ブックの外のページとして置く
// （バインダにまとまるタイプは、そのページだけの新しいバインダに入れる。名前はページと同じ）。
// 置き場は、そのタイプだけを置くシステムフォルダ（holdsPageType）があればその中の写したサンプルのフォルダ（名前は「サンプル」）、無ければ日付フォルダ（library/date-folder.ts）の末尾。
// 作例の形が描くのに使うほかの作例（drawsFrom）も、たどって同じ所へ写し（中の id はそのまま）、写した形がその写しを指すよう付け替える。
// 名前は作例の名前（置くフォルダのほかの物と重なれば番号を付ける）。写せるのは page-add を使わせるタイプの作例だけ（page-create と同じに、ブックの外に作る前に問う）
import { z } from "zod"
import type { MessageKey } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import { ANY_PAGE_TYPE } from "../../../core/def/action"
import { CREATES_NOTHING } from "../../../core/def/permission-scope"
import { freeTitle, titlesIn } from "../../../core/entry-titles"
import type { Library } from "../../../core/folders"
import { type Lang, translate } from "../../../core/i18n/i18n"
import { idInText } from "../../../core/id-in-text"
import type { AnyPage, LineupEntry } from "../../../core/schema/book"
import { kit } from "../kit"
import { withDateFolder } from "../library/date-folder"
import { placeDeclined, withNewFolder } from "../library/entries"
import { placedMade } from "../library/moves"
import { systemFolderIdOf } from "../library/system-folders"
import { renewedIds } from "../utils/ids"
import { isMoveRefusal } from "../utils/placed-entry"
import { type Example, examplePage, examplesOf, examplesWith, renamedRefs } from "./examples"

// 作例 example を言語 lang で組み、中の id を newId で振り直したページの中身（ページの id は持たない。ツアー用のブックのページも、これで作る）
export function renewedExample(catalog: CoreCatalog, example: Example, lang: Lang, newId: () => string) {
  const page = examplePage(catalog, example, lang)
  const { id: _id, ...content } = page
  return renewedIds(catalog, page, content, newId)
}

const ARGS = z.strictObject({ example: z.string().min(1) })

export const EXAMPLE_COPY = kit.defineAction({
  id: "example-copy",
  aiDescription:
    "Copy an example (its id, as a page type lists in actions) into the library, as a page of its own outside books (in a new binder of its own, for a page type whose pages go in a binder), in the user's language and with new ids, named as the example (with a number when that folder has an entry of that title): at the end of the folder named today's date (YYYY-MM-DD) in the documents folder, or, for a page type that a system folder alone holds (such as datasets), in the Samples folder in that system folder; the folder is made when missing. The examples its shapes draw from (such as the dataset of a chart) are copied with it the same way (keeping the ids inside them), and the copies draw from those copies. Change the copies as you like; the examples stay as they are. Returns page (the new page's id), folder (the id of the folder it was put in), for a page in a new binder binder (its id), and drawsFrom: the copies of the examples it draws from, each with example, page, folder and binder (left out when there are none). Refused for an example that does not exist.",
  title: "Copy example",
  target: "library",
  // 作るページのタイプは、作例と、その形が描くのに使う作例から決まる（無い作例なら、どれかのタイプ。行うときに断る）。入れる先は決まった所で、引数では言えないので置き場所では問わない
  permissionScope: (args: { example: string }, catalog: CoreCatalog) => {
    const example = examplesOf(catalog).find(e => e.def.id === args.example)
    const types = example ? [...new Set(examplesWith(catalog, example).map(e => e.type))] : [ANY_PAGE_TYPE]
    return { books: [], pages: types.map(creates => ({ creates })), creates: CREATES_NOTHING }
  },
  args: ARGS,
  run: (library, args, ctx) => {
    const example = examplesOf(ctx.catalog).find(e => e.def.id === args.example)
    if (!example) return { declined: `example: there is no example ${idInText(args.example)}` }
    // 写す作例ごとに、中身と、ページ・バインダ・置くフォルダの id（振る順は、作例ごとにページ・バインダ・フォルダ）。
    // 中の id を振り直すのは名指した作例だけ。描くのに使う作例は中の id をそのまま写す（グラフの列のように、形が指す先の中の id を素の文字で持つことがある）
    const copies = examplesWith(ctx.catalog, example).map(e => {
      const { id: _id, ...content } = examplePage(ctx.catalog, e, ctx.lang)
      const renewed = e === example ? renewedExample(ctx.catalog, e, ctx.lang, ctx.newId) : content
      const id = ctx.newId()
      const binder = ctx.catalog.pageTypes.get(e.type)?.grouping === "binder" ? ctx.newId() : undefined
      return { example: e, renewed, id, binder, folder: ctx.newId() }
    })
    const renamed = new Map(copies.map(c => [c.example.def.id, c.id]))
    let next: Library = library
    const placed: { example: string; page: string; folder: string; binder?: string }[] = []
    for (const copy of copies) {
      const at = placeFor(next, ctx.catalog, copy.example, ctx.lang, ctx.today, copy.folder)
      if (!at) return { declined: "there is no folder to put the copy in" }
      const holder = at.library.folders[at.folder]
      if (holder?.folderRole !== "folder") return { declined: "there is no folder to put the copy in" }
      const content = renamedRefs(ctx.catalog, copy.renewed, renamed)
      const title = freeTitle(content.title, titlesIn(at.library, holder, ctx.naming))
      const page = { ...content, id: copy.id, title } as unknown as AnyPage
      const entry: LineupEntry =
        copy.binder === undefined
          ? page
          : { kind: "binder", id: copy.binder, title, pageType: copy.example.type, lineup: [page] }
      const made = placedMade(at.library, entry, at.folder)
      if (isMoveRefusal(made)) return placeDeclined(made, entry.id, at.folder)
      next = made
      placed.push({
        example: copy.example.def.id,
        page: copy.id,
        folder: at.folder,
        ...(copy.binder === undefined ? {} : { binder: copy.binder }),
      })
    }
    const [first, ...drawsFrom] = placed
    if (!first) return { declined: `example: there is no example ${idInText(args.example)}` }
    const { example: _example, ...main } = first
    return { next, result: { ...main, ...(drawsFrom.length > 0 ? { drawsFrom } : {}) } }
  },
})

// 作例 example の写しを置くフォルダ: そのタイプだけを置くシステムフォルダがあれば、その直下の写したサンプルのフォルダ（名前は言語 lang の「サンプル」。無ければ作る）、無ければ日付 today の日付フォルダ。
// 無ければ、id がその id のフォルダを先頭に足す。置けるフォルダが無ければ null
function placeFor(
  library: Library,
  catalog: CoreCatalog,
  example: Example,
  lang: Lang,
  today: string,
  id: string,
): { library: Library; folder: string } | null {
  const mark = [...catalog.systemFolders.values()].find(f => f.holdsPageType === example.type)?.id
  if (mark === undefined) return withDateFolder(library, today, id)
  const into = systemFolderIdOf(library.folders, mark)
  if (into === undefined) return null
  const title = translate(catalog.messages, lang, kit.message("Samples") as MessageKey)
  const found = library.folders[into]?.lineup.find(r => {
    const row = r.kind === "folder" ? library.folders[r.id] : undefined
    return row?.folderRole === "folder" && row.title === title
  })?.id
  if (found !== undefined) return { library, folder: found }
  const made = withNewFolder(library, id, title, into, 0)
  return made ? { library: made, folder: id } : null
}
