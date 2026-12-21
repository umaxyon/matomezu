// 書庫からページ・バインダ・ブックを写す: entry-duplicate は、ページ・バインダ（ブックの中でも外でも）とブックを、すぐ後ろか、写す先 into に複製する（ページ・バインダの本体はページタブの page-duplicate・binder-duplicate と同じ）。
// 写す先へは、バックヤードの中のブックからも写し出し、バックヤードの中のブック・バインダへも写し入れる（バックヤードそのものへは入れない）。
// 書庫が対象。本体が同じなので、ページのタイプが本体のアクションを外していれば（without）、これもそのタイプで断る
import { z } from "zod"
import { findBinder, findPage, NO_BINDER, NO_PAGE } from "../../../core/book"
import { catalogBooksOf } from "../../../core/book-read"
import type { ActionContext, Declined, RunContext } from "../../../core/def/action"
import { placeOf } from "../../../core/entries"
import { freeTitle, retitled, titleOf, titlesIn } from "../../../core/entry-titles"
import type { Folder, Library } from "../../../core/folders"
import { bookOf, withBinderEntry } from "../../../core/folders-books"
import { bookIdOf, outsideBinderIn, outsidePageIn } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import { inspect } from "../../../core/inspect"
import { referableTarget } from "../../../core/references"
import type { Book, LineupEntry } from "../../../core/schema/book"
import { kit } from "../kit"
import { BINDER_DUPLICATE, duplicatedBinder } from "../pages/binders"
import { duplicatedBook, UNSEEN_REFERENCE } from "../pages/book-duplicate"
import { duplicatedPage, PAGE_DUPLICATE } from "../pages/page-duplicate"
import { isMoveRefusal, placedEntry } from "../utils/placed-entry"
import { delegatedDeclined } from "../utils/refusal"
import { withBook } from "../utils/with-book"
import {
  bookHolding,
  inBackyardDeclined,
  MOVES,
  moveDeclined,
  moveIntoCheck,
  notMovedIntoDeclined,
  notPlacedDeclined,
  numbered,
  placeDeclined,
  placedOutsideBooks,
  placedOutsideTrash,
  unreadHolderDeclined,
} from "./entries"
import { movedWithBinders, placedMade } from "./moves"

// 写した書庫と、写しの id entry（写す先へ写したまとまるタイプのページに、そのページだけのバインダを作ったなら、その id binder も）
type Copied = { next: Library; result: { entry: string; binder?: string } } | Declined

// ページのタイプが、アクション action を外しているときの断り
const typeLeavesOut = (action: string): Declined => delegatedDeclined({ ok: false, reason: "not-allowed" }, action)

// ページのタイプ type で、アクション action を使えるか（ブックの外の物を写す前に問う）
const typeAllows = (ctx: ActionContext, action: string, type: string): boolean =>
  inspect(ctx.catalog, { kind: "type", action, type }).value === true

// ブックの外のバインダ（id は binder）の中のページ entry を、そのバインダの中のすぐ後ろに複製した書庫
function copiedInOutsideBinder(library: Library, binder: string, entry: string, ctx: ActionContext): Copied {
  const was = outsideBinderIn(library, binder)
  if (!was) return unreadHolderDeclined(library.folders, entry, binder)
  if (!typeAllows(ctx, PAGE_DUPLICATE.id, was.pageType)) return typeLeavesOut(PAGE_DUPLICATE.id)
  const done = duplicatedPage(ctx.catalog, { id: was.id, lineup: [was] }, entry, undefined, ctx.newId)
  if ("declined" in done) return done
  const now = findBinder(done.book, was.id)
  return now !== NO_BINDER
    ? { next: withBinderEntry(library, was, now), result: { entry: done.page } }
    : { declined: `binder ${idInText(was.id)} did not stay after the copy of ${idInText(entry)} was added` }
}

// 書庫ホームかフォルダの直下に在る、ブックの外のページ・バインダとブック entry を、同じフォルダのすぐ後ろに複製した書庫（バインダは中のページごと。名前は、そのフォルダのほかの物と重ならない番号付き）
function copiedOutsideBooks(library: Library, entry: string, ctx: ActionContext): Copied {
  const place = placedOutsideBooks(library.folders, entry)
  if (!place) {
    const holder = placedOutsideTrash(library.folders, entry)?.holder
    if (!holder) return notPlacedDeclined(entry)
    return holder.folderRole === "backyard"
      ? inBackyardDeclined(entry)
      : unreadHolderDeclined(library.folders, entry, holder.id)
  }
  const { holder } = place
  const titled = (title: string) => freeTitle(title, titlesIn(library, holder, ctx.naming))
  // 写した物 copy を、元のすぐ後ろに置く
  const placed = (copy: LineupEntry | undefined): Copied => {
    if (!copy) return { declined: `the copy of ${idInText(entry)} was not made` }
    const next = placedMade(library, copy, holder.id, holder.lineup.findIndex(r => r.id === entry) + 1)
    return isMoveRefusal(next) ? placeDeclined(next, copy.id, holder.id) : { next, result: { entry: copy.id } }
  }
  const page = outsidePageIn(library, entry)
  if (page) {
    if (!typeAllows(ctx, PAGE_DUPLICATE.id, page.type)) return typeLeavesOut(PAGE_DUPLICATE.id)
    const done = duplicatedPage(
      ctx.catalog,
      { id: holder.id, lineup: [page as LineupEntry] },
      entry,
      titled(page.title),
      ctx.newId,
    )
    if ("declined" in done) return done
    const at = findPage(done.book, done.page)
    return placed(at === NO_PAGE ? undefined : (at.page as LineupEntry))
  }
  if (place.ref.kind === "book")
    return copiedBook(library, entry, holder.id, holder.lineup.findIndex(r => r.id === entry) + 1, ctx)
  const binder = outsideBinderIn(library, entry)
  if (!binder)
    return place.ref.kind === "page" || place.ref.kind === "binder"
      ? { declined: `entry: ${place.ref.kind} ${idInText(entry)} cannot be read` }
      : { declined: `entry: ${idInText(entry)} is a ${place.ref.kind}, which is not duplicated` }
  if (!typeAllows(ctx, BINDER_DUPLICATE.id, binder.pageType)) return typeLeavesOut(BINDER_DUPLICATE.id)
  const lone = { id: holder.id, lineup: [binder] }
  const done = duplicatedBinder(ctx.catalog, lone, entry, titled(binder.title), ctx.newId)
  if ("declined" in done) return done
  const copy = findBinder(done.book, done.binder)
  return placed(copy === NO_BINDER ? undefined : copy)
}

// ブック entry を、フォルダ into の index 番目に写した書庫（名前は、into の直下のほかの物と重なれば番号を付ける）。
// 中身を組めない・中の参照エントリの指す先がもう指せない（ゴミ箱・読めない物のフォルダに居るなど）・ページのタイプが複製を外していれば断る
function copiedBook(
  library: Library,
  entry: string,
  into: string,
  index: number | undefined,
  ctx: ActionContext,
): Copied {
  const source = bookOf(library, entry)
  if (!source) return { declined: `entry: book ${idInText(entry)} holds something that cannot be read` }
  for (const e of source.lineup) {
    if (e.kind === "reference") {
      if (!referableTarget(library.folders, e.of))
        return {
          declined: `entry: book ${idInText(entry)} holds a reference to ${e.of.kind} ${idInText(e.of.id)}, which is in the trash, cannot be read or cannot be referred to`,
          kind: UNSEEN_REFERENCE,
        }
      continue
    }
    const [action, type] = e.kind === "binder" ? [BINDER_DUPLICATE.id, e.pageType] : [PAGE_DUPLICATE.id, e.type]
    if (!typeAllows(ctx, action, type)) return typeLeavesOut(action)
  }
  const to = library.folders[into]
  if (!to) return { declined: `into: there is no folder ${idInText(into)}` }
  const copy = duplicatedBook(
    ctx.catalog,
    source,
    freeTitle(source.title, titlesIn(library, to, ctx.naming)),
    ctx.newId,
  )
  if ("declined" in copy) return copy
  const next = placedEntry(withBook(library, copy), { kind: "book", id: copy.id }, into, index)
  return isMoveRefusal(next) ? placeDeclined(next, copy.id, into) : { next, result: { entry: copy.id } }
}

// ブック book の中のページ・バインダ entry のタイプ（無ければ undefined）
const pageTypeIn = (book: Book, entry: string): string | undefined => {
  const at = findPage(book, entry)
  return at === NO_PAGE ? undefined : at.page.type
}
const binderTypeIn = (book: Book, entry: string): string | undefined => {
  const at = findBinder(book, entry)
  return at === NO_BINDER ? undefined : at.pageType
}

// エントリ entry を、元のすぐ後ろに写した書庫。ブックの中の物は、how が "delegated" なら本体のアクションをアクションデリゲートで行い
// （そのブックの認可ステップに問う）、"pure" なら問わずに写す（ほかの所へ写す途中の、元のブックが最後には変わらない写し）
function copiedBeside(
  library: Library,
  entry: string,
  ctx: RunContext,
  how: "delegated" | "pure" = "delegated",
): Copied {
  const book = bookHolding(library, entry)
  if (book && how === "pure") {
    const binder = library.folders[entry]?.folderRole === "binder"
    // ページのタイプが本体のアクションを外していれば（without）、デリゲートを通すときと同じく断る
    const action = binder ? BINDER_DUPLICATE.id : PAGE_DUPLICATE.id
    const type = binder ? binderTypeIn(book, entry) : pageTypeIn(book, entry)
    if (type !== undefined && !typeAllows(ctx, action, type)) return typeLeavesOut(action)
    const done = binder
      ? duplicatedBinder(ctx.catalog, book, entry, undefined, ctx.newId)
      : duplicatedPage(ctx.catalog, book, entry, undefined, ctx.newId)
    if ("declined" in done) return done
    return { next: withBook(library, done.book), result: { entry: "binder" in done ? done.binder : done.page } }
  }
  if (!book) {
    const holder = placedOutsideTrash(library.folders, entry)?.holder
    return holder?.folderRole === "binder"
      ? copiedInOutsideBinder(library, holder.id, entry, ctx)
      : copiedOutsideBooks(library, entry, ctx)
  }
  // ブックの中の物は、本体のアクションをアクションデリゲートで行う
  const binder = library.folders[entry]?.folderRole === "binder"
  const done = binder
    ? ctx.delegate.perform(book, BINDER_DUPLICATE.id, { binder: entry })
    : ctx.delegate.perform(book, PAGE_DUPLICATE.id, { page: entry })
  if (!done.ok) return delegatedDeclined(done, binder ? BINDER_DUPLICATE.id : PAGE_DUPLICATE.id)
  const made = done.result as { binder: string } | { page: string }
  return { next: withBook(library, done.next), result: { entry: "binder" in made ? made.binder : made.page } }
}

// エントリ entry（写す物か写す先）が、開けないバックヤードのブック（配布元の値が無いマニュアルなど）か、その中に在るか
function inHiddenBook(ctx: ActionContext, library: Library, entry: string): boolean {
  const book = library.folders[entry]?.folderRole === "book" ? entry : bookIdOf(library.folders, entry)
  return book !== undefined && catalogBooksOf(ctx.catalog, Object.values(library.folders)).hidden[book] === true
}

// エントリ entry を、フォルダ into の index 番目（言わなければ末尾）に写した書庫。ページ・バインダは、元のすぐ後ろに写してから、動かす計算で into へ置く
// （バインダのタイプと紙・まとまるタイプのページのバインダの出来方は、動かすときと同じ）。名前は元の名前で、into の直下のほかの物と重なれば番号を付ける
function copiedInto(library: Library, entry: string, into: string, index: number | undefined, ctx: RunContext): Copied {
  if (inHiddenBook(ctx, library, entry)) return notPlacedDeclined(entry)
  if (inHiddenBook(ctx, library, into)) return { declined: `into: there is no folder ${idInText(into)}` }
  if (library.folders[into]?.folderRole === "backyard")
    return { declined: `into: ${idInText(into)} is a backyard, which nothing is copied into` }
  const place = placeOf(library.folders, entry)
  if (place?.ref.kind === "book") return copiedBook(library, entry, into, index, ctx)
  const why = moveIntoCheck(ctx.catalog, library, entry, into)
  if (why !== MOVES) return notMovedIntoDeclined(why, entry, into)
  const kind = place?.ref.kind === "binder" ? "binder" : "page"
  const title = titleOf(library, kind, entry, ctx.naming)
  // 写す先がほかのブックか、ブックの外なら、元のブックは最後には変わらないので、元のブックの認可ステップに問わずに写す
  const from = bookIdOf(library.folders, entry)
  const to = library.folders[into]?.folderRole === "book" ? into : bookIdOf(library.folders, into)
  const beside = copiedBeside(library, entry, ctx, from !== to ? "pure" : "delegated")
  if ("declined" in beside) return beside
  const copy = beside.result.entry
  const moved = movedWithBinders(ctx.catalog, beside.next, copy, into, index, ctx.naming, () => ctx.newId(), "copy")
  // 写す先が元の入れ物で、置く所が元のすぐ後ろなら、写したままでよい
  if (moved === "same-place") return beside
  if (isMoveRefusal(moved)) return moveDeclined(moved, entry, into)
  const renamed = title === undefined ? moved.next : (retitled(moved.next, kind, copy, title, ctx.naming) ?? moved.next)
  const named = withUnchangedKept(library, renamed)
  if (moved.made) return { next: named, result: { entry: copy, binder: moved.made.id } }
  const next = numbered(named, kind, copy, into, ctx.naming)
  return "declined" in next ? next : { next, result: { entry: copy } }
}

// 書庫 next の、元の書庫 library と同じ中身のフォルダを、元の物に戻した書庫（写してから出した元の入れ物は、作り直されても中身が同じ。
// 変わった物として認可ステップの守らせることに見せない）
function withUnchangedKept(library: Library, next: Library): Library {
  const kept = Object.entries(next.folders).flatMap(([id, f]) => {
    const was = library.folders[id]
    return was && was !== f && sameFolder(was, f) ? [[id, was] as const] : []
  })
  return kept.length === 0 ? next : { ...next, folders: { ...next.folders, ...Object.fromEntries(kept) } }
}

// フォルダ a と b が同じ中身か（並びは同じ中身のエントリが同じ順。ほかの項目は同じ値）
function sameFolder(a: Folder, b: Folder): boolean {
  const keys = Object.keys(a) as (keyof Folder)[]
  if (keys.length !== Object.keys(b).length) return false
  return keys.every(k =>
    k === "lineup"
      ? a.lineup.length === b.lineup.length && a.lineup.every((e, i) => sameFields(e, b.lineup[i]))
      : a[k] === b[k],
  )
}

// 値 a と b が、同じ項目に同じ値を持つか（1 段だけ見る）
function sameFields(a: object, b: object | undefined): boolean {
  if (a === b) return true
  if (b === undefined) return false
  const keys = Object.keys(a) as (keyof typeof a)[]
  return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k])
}

export const ENTRY_DUPLICATE = kit.defineAction({
  id: "entry-duplicate",
  aiDescription:
    "Duplicate a page or a binder (with its pages), in a book or not, or a book (with everything in it; its references point where the original's do): entry is its id. Without into, the copy goes right after it, in the same place (the same book, binder or folder), named after the original with a number (such as \"Plan 2\"). With into (the id of the library home, a folder, a book or a binder) and index (its position there; without it, at the end), the copy goes there, where entry-move would take the original (a page of a type kept in binders gets a binder of its own outside one, returned as binder), with the original's title (numbered only if the same title is there). into may be in a backyard (such as a worker book), and entry too, to copy it out (but not into a backyard itself). Everything in the copy gets new ids; the lock and notes or marks are not copied (a book's settings are). Returns the copy's id as entry. Refused for a folder, a book holding something that cannot be read or a reference that could not be placed now (such as to something in the trash), an entry in the trash, a page type whose pages cannot be duplicated or that leaves page-duplicate (binder-duplicate for a binder) out, a binder holding a page that cannot be duplicated or read, or an into that entry-move would refuse for the original (such as the trash, or a binder of another page type); refused (with a reason) for a page holding an item that cannot be copied.",
  title: "Duplicate",
  target: "library",
  permissionScope: { entry: "entry", where: "copy", into: "into" },
  args: z.strictObject({
    entry: z.string().min(1),
    into: z.string().min(1).optional(),
    index: z.number().int().min(0).optional(),
  }),
  run: (library, args, ctx) => {
    if (args.into !== undefined) return copiedInto(library, args.entry, args.into, args.index, ctx)
    if (args.index !== undefined)
      return { declined: "index: give into too (without into, the copy goes right after the original)" }
    return copiedBeside(library, args.entry, ctx)
  },
})
