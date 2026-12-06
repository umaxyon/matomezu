// 書庫からページを作る: page-create は、ブックの中か、書庫ホーム・フォルダの直下（ブックの外）にページを作る（本体はページタブの page-add と同じ）。書庫が対象。
// 書庫ホーム・フォルダでは、バインダにまとまるタイプのページは、そのページだけの新しいバインダに入る。ブックの外のバインダを名指せば、その中に足す。
// 入れるフォルダを言わなければ、日付フォルダ（date-folder.ts）の末尾に入る。
// 本体が同じなので、ページのタイプが page-add を外していれば（without）、これもそのタイプで断る
import { z } from "zod"
import { findBinder, NO_BINDER } from "../../../core/book"
import type { Declined, RunContext } from "../../../core/def/action"
import { CREATES_NOTHING } from "../../../core/def/permission-scope"
import { titlesIn } from "../../../core/entry-titles"
import { HOME_ID, type HomeOrFolder, type Library } from "../../../core/folders"
import { bookOf, withBinderEntry } from "../../../core/folders-books"
import { bookIdOf, inTrash, outsideBinderIn, pinnedCount } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import { inspect } from "../../../core/inspect"
import type { StageLineup } from "../../../core/schema/book"
import { kit } from "../kit"
import {
  describeNewPage,
  NEW_PAGE_ARGS,
  type NewPageResult,
  PAGE_ADD,
  untitledAmong,
  withNewPage,
} from "../pages/page-add"
import { isMoveRefusal } from "../utils/placed-entry"
import { delegatedDeclined } from "../utils/refusal"
import { withBook } from "../utils/with-book"
import { withDateFolder } from "./date-folder"
import {
  holdsEntries,
  isNotOverwritten,
  overwriteDeclined,
  overwritten,
  placeDeclined,
  placedOutsideTrash,
  REPLACES_NOTHING,
} from "./entries"
import { placedMade } from "./moves"

// 入れるフォルダを言わないときは、位置 index も言えない（日付フォルダが、まだ無いかもしれない）
const withFolder = <T extends typeof NEW_PAGE_ARGS>(args: T) =>
  args
    .extend({ folder: idRef(z.string().min(1)).optional() })
    .refine(a => a.folder !== undefined || a.index === undefined, { path: ["index"], message: "index needs folder" })
const PAGE_CREATE_ARGS = withFolder(NEW_PAGE_ARGS)
// 上書きして作るときは、入れるフォルダ（書庫ホーム・フォルダ）と、消えると利用者が確かめた物の id replaces（今 同じ名前で在る物がそれと違えば断る）を言う
const withReplaced = <T extends typeof NEW_PAGE_ARGS>(args: T) =>
  args.extend({ folder: idRef(z.string().min(1)), replaces: idRef(z.string().min(1)) })
const PAGE_CREATE_OVER_ARGS = withReplaced(NEW_PAGE_ARGS)

export const PAGE_CREATE = kit.defineAction({
  id: "page-create",
  aiDescription:
    "Create a page in the library: folder is the id of a book, of a folder, of the library home or of a binder that is not in a book (see read_folder). Without folder the page goes into the folder named today's date (YYYY-MM-DD) in the documents folder, made when missing (at its end; index is not taken). The other arguments are those of page-add. In a book it does what page-add does. In a folder or the library home the page is made outside books: index is the position among the entries of that folder (the end without it; not before the system folders of the library home), and a page of a type that goes in a binder takes into {newBinder} only (a new binder holding that page is put in the folder). In a binder that is not in a book the page is added to that binder (leave into out; index is the position in the binder). Returns what page-add returns, and folder: the id of what the new entry was put in (the book, the binder that is not in a book, or the folder). Refused for a folder in the trash, for a title another entry of the folder has, for a page type that leaves page-add out, and as page-add refuses. Only the user can replace the entry with the same title (page-create-over).",
  title: "New page",
  target: "library",
  // 作るページのタイプと入れるフォルダで問う（core が、ブックならそのブックに、ほかなら空のページで問う）
  permissionScope: (args: { folder?: string | undefined; type: string }) => ({
    books: [],
    pages: [{ creates: args.type, ...(args.folder === undefined ? {} : { into: args.folder }) }],
    creates: CREATES_NOTHING,
  }),
  args: PAGE_CREATE_ARGS,
  describeArgs: catalog => withFolder(describeNewPage(catalog) as typeof NEW_PAGE_ARGS),
  run: (library, { folder, ...args }, ctx) =>
    folder === undefined ? createdInDateFolder(library, args, ctx) : createdIn(library, folder, args, ctx),
})

// 上書きして作る: 書庫ホーム・フォルダの直下の、同じ名前の物を中身ごと消し（ゴミ箱に入れない）、新しいページをその位置に作る（書庫の履歴の段 1 つで、両方戻る）。利用者だけ
export const PAGE_CREATE_OVER = kit.defineAction({
  id: "page-create-over",
  userOnly: true,
  aiDescription:
    "Create a page in a folder or the library home like page-create, replacing the entry with the same title there: that entry is deleted with everything in it (it does not go to the trash) and the new page takes its place in the lineup. Only the user can do this.",
  title: "New page and replace",
  target: "library",
  // 上書きで消える物も、中身ごと変える物として名乗る（ロック中なら、行う前に分かる）
  permissionScope: (args: { folder: string; type: string; replaces: string }) => ({
    books: [],
    pages: [{ creates: args.type, into: args.folder }],
    entries: [{ entry: args.replaces, where: "all-pages" as const }],
    creates: CREATES_NOTHING,
  }),
  args: PAGE_CREATE_OVER_ARGS,
  describeArgs: catalog => withReplaced(describeNewPage(catalog) as typeof NEW_PAGE_ARGS),
  run: (library, { folder, replaces, ...args }, ctx) => {
    if (!holdsEntries(library.folders, folder))
      return { declined: `folder: ${idInText(folder)} is not the library home or a folder outside the trash` }
    return createdIn(library, folder, args, ctx, replaces)
  },
})

type Args = z.output<typeof NEW_PAGE_ARGS>
type Ctx = RunContext

// ページのタイプ type が page-add を使わせるか（ブックの外に作る前に問う。ブックの中は、page-add をアクションデリゲートで行う）
const typeLetsAdd = (ctx: Ctx, type: string): boolean =>
  inspect(ctx.catalog, { kind: "type", action: PAGE_ADD.id, type }).value === true

// ページのタイプが page-add を外しているときの断り（ブックの中で、アクションデリゲートが断るときと同じ文）
const NOT_ADDABLE: Declined = delegatedDeclined({ ok: false, reason: "not-allowed" }, PAGE_ADD.id)

// ブックの外のバインダとして開けない（outsideBinderIn に無い）バインダ binder の断り: ブックの中に在る・ゴミ箱の中に在る・読めないページが在る
function unreadBinderDeclined(library: Library, binder: string): Declined {
  const b = idInText(binder)
  const book = bookIdOf(library.folders, binder)
  if (book !== undefined)
    return {
      declined: `folder: binder ${b} is in book ${idInText(book)}: give the book as folder and the binder as into.binder`,
    }
  if (inTrash(library.folders, binder)) return { declined: `folder: binder ${b} is in the trash` }
  return { declined: `folder: binder ${b} has a page that cannot be read` }
}

// フォルダ folder（ブック・ブックの外のバインダ・書庫ホーム・フォルダ）にページを作る。
// replaces（REPLACES_NOTHING でなければ）は、書庫ホーム・フォルダの直下の同じ名前のその物を消して、その位置に作る（同じ名前の物がそれと違えば断る）
function createdIn(library: Library, folder: string, args: Args, ctx: Ctx, replaces = REPLACES_NOTHING) {
  const holder = library.folders[folder]
  if (holder?.folderRole === "book") {
    if (placedOutsideTrash(library.folders, folder) === undefined)
      return { declined: `folder: book ${idInText(folder)} is in the trash` }
    const book = bookOf(library, folder)
    if (!book) return { declined: `folder: book ${idInText(folder)} cannot be read` }
    const done = ctx.delegate.perform(book, PAGE_ADD.id, args)
    if (!done.ok) return delegatedDeclined(done, PAGE_ADD.id)
    return { next: withBook(library, done.next), result: { ...(done.result as NewPageResult), folder } }
  }
  if (holder?.folderRole === "binder") {
    // ブックの外のバインダ: その中に足す（into は書かないか、そのバインダを名指す）
    const binder = outsideBinderIn(library, folder)
    if (!binder) return unreadBinderDeclined(library, folder)
    if (args.into && !("binder" in args.into && args.into.binder === folder))
      return { declined: `into: the page goes into binder ${idInText(folder)} itself, so leave into out` }
    if (!typeLetsAdd(ctx, args.type)) return NOT_ADDABLE
    const done = withNewPage(
      ctx.catalog,
      { id: binder.id, lineup: [binder] },
      { ...args, into: { binder: folder } },
      ctx,
    )
    if ("declined" in done) return done
    const now = findBinder(done.book, binder.id)
    return now === NO_BINDER
      ? { declined: `binder ${idInText(binder.id)} did not stay after the page was added` }
      : { next: withBinderEntry(library, binder, now), result: { ...done.result, folder } }
  }
  if (!holder) return { declined: `folder: there is no folder ${idInText(folder)}` }
  if (!holdsEntries(library.folders, folder))
    return holder.folderRole === "trash" || inTrash(library.folders, folder)
      ? { declined: `folder: ${idInText(folder)} is the trash or in it` }
      : {
          declined: `folder: ${idInText(folder)} is ${holder.folderRole === "backyard" ? "a backyard" : "the folder of unreadable entries"}, where pages are not made`,
        }
  // 書庫ホームでは、先頭に並ぶシステムフォルダより前に置けない
  const { index, ...rest } = args
  if (index !== undefined && folder === HOME_ID && index < pinnedCount(library.folders))
    return {
      declined: `index: the system folders come first in the library home, so index is at least ${pinnedCount(library.folders)}`,
    }
  const made = madeOutside(library, holder, rest, ctx)
  const at = index ?? (replaces === REPLACES_NOTHING ? undefined : indexIn(holder, replaces))
  if ("declined" in made) return made
  const { entry } = made
  const placed = placedMade(library, entry, folder, at)
  if (isMoveRefusal(placed)) return placeDeclined(placed, entry.id, folder)
  const kind = entry.kind === "binder" ? "binder" : "page"
  const next =
    replaces === REPLACES_NOTHING ? placed : overwritten(placed, kind, entry.id, folder, replaces, ctx.naming)
  return isNotOverwritten(next)
    ? overwriteDeclined(next, entry.id, folder, replaces)
    : { next, result: { ...made.result, folder } }
}

// フォルダ holder に置く、ブックの外のページ（バインダにまとまるタイプなら、そのページだけの新しいバインダ）を作った物と、page-add の result（作れなければ、わけを添えた断り）。
// 名前を言わなければ、置くフォルダの名前と重ならない「（無題）」（バインダにまとまるタイプは、フォルダに並ぶのがバインダなので、ページの名前は本体に任せる）
function madeOutside(
  library: Library,
  holder: HomeOrFolder,
  args: Omit<Args, "index">,
  ctx: Ctx,
): { entry: StageLineup["lineup"][number]; result: NewPageResult } | Declined {
  if (!typeLetsAdd(ctx, args.type)) return NOT_ADDABLE
  const title =
    args.title ?? (args.into ? undefined : untitledAmong(ctx.catalog, ctx.lang, titlesIn(library, holder, ctx.naming)))
  const empty: StageLineup = { id: holder.id, lineup: [] }
  const done = withNewPage(ctx.catalog, empty, { ...args, ...(title ? { title } : {}) }, ctx)
  if ("declined" in done) return done
  const [entry] = done.book.lineup
  return entry ? { entry, result: done.result } : { declined: "page-add made no page" }
}

// 入れるフォルダを言わずに作る: 日付フォルダの末尾に入れる（日付フォルダが無ければ、同じ書き込みで作る）。
// 日付フォルダの id は、ページの id の前に、いつも引く（日付フォルダがもう在っても、振る id の順が変わらない）
function createdInDateFolder(library: Library, args: Args, ctx: Ctx) {
  const placed = withDateFolder(library, ctx.today, ctx.newId())
  const holder = placed?.library.folders[placed.folder]
  if (!placed || holder?.folderRole !== "folder")
    return {
      declined: !placed
        ? "folder: not given, and there is no documents folder to make the folder of today's date in"
        : `folder: not given, and the folder of today's date ${idInText(placed.folder)} is not a plain folder`,
    }
  const made = madeOutside(placed.library, holder, args, ctx)
  if ("declined" in made) return made
  const next = placedMade(placed.library, made.entry, placed.folder)
  return isMoveRefusal(next)
    ? placeDeclined(next, made.entry.id, placed.folder)
    : { next, result: { ...made.result, folder: placed.folder } }
}

// フォルダ holder の直下の並びでの、エントリ id の位置（無ければ undefined で、末尾に入れる）
function indexIn(holder: HomeOrFolder, id: string): number | undefined {
  const at = holder.lineup.findIndex(r => r.id === id)
  return at < 0 ? undefined : at
}
