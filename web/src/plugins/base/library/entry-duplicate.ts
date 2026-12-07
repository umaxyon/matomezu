// 書庫からページ・バインダ・ブックを写す: entry-duplicate は、ページ・バインダ（ブックの中でも外でも）とブックを、すぐ後ろに複製する（ページ・バインダの本体はページタブの page-duplicate・binder-duplicate と同じ）。
// 書庫が対象。本体が同じなので、ページのタイプが本体のアクションを外していれば（without）、これもそのタイプで断る
import { z } from "zod"
import { findBinder, findPage, NO_BINDER, NO_PAGE, shownLineupOf } from "../../../core/book"
import type { ActionContext, Declined } from "../../../core/def/action"
import { freeTitle, titlesIn } from "../../../core/entry-titles"
import type { Library } from "../../../core/folders"
import { bookOf, withBinderEntry } from "../../../core/folders-books"
import { outsideBinderIn, outsidePageIn } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import { inspect } from "../../../core/inspect"
import { referableTarget } from "../../../core/references"
import type { LineupEntry } from "../../../core/schema/book"
import { kit } from "../kit"
import { BINDER_DUPLICATE, duplicatedBinder } from "../pages/binders"
import { duplicatedBook, UNSEEN_REFERENCE } from "../pages/book-duplicate"
import { duplicatedPage, PAGE_DUPLICATE } from "../pages/page-duplicate"
import { isMoveRefusal, placedEntry, shownIndexOf } from "../utils/placed-entry"
import { delegatedDeclined } from "../utils/refusal"
import { withBook } from "../utils/with-book"
import {
  bookHolding,
  inBackyardDeclined,
  notPlacedDeclined,
  placeDeclined,
  placedOutsideBooks,
  shownPlaceOf,
  unreadHolderDeclined,
} from "./entries"
import { placedMade } from "./moves"

type Copied = { next: Library; result: { entry: string } } | Declined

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
  const shown = shownPlaceOf(library, entry)
  const place = shown && placedOutsideBooks(library.folders, entry)
  if (!place) {
    if (!shown) return notPlacedDeclined(entry)
    return shown.holder.folderRole === "backyard"
      ? inBackyardDeclined(entry)
      : unreadHolderDeclined(library.folders, entry, shown.holder.id)
  }
  const { holder } = place
  const titled = (title: string) => freeTitle(title, titlesIn(library, holder, ctx.naming))
  // 写した物 copy を、元のすぐ後ろに置く
  const placed = (copy: LineupEntry | undefined): Copied => {
    if (!copy) return { declined: `the copy of ${idInText(entry)} was not made` }
    const next = placedMade(library, copy, holder.id, (shownIndexOf(holder.lineup, entry, library.pages) ?? -1) + 1)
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
  if (place.ref.kind === "book") return copiedBook(library, entry, holder.id, titled, ctx)
  const binder = outsideBinderIn(library, entry)
  if (!binder)
    return place.ref.kind === "page" || place.ref.kind === "binder"
      ? { declined: `entry: ${place.ref.kind} ${idInText(entry)} cannot be read` }
      : { declined: `entry: ${idInText(entry)} is a ${place.ref.kind}, which is not duplicated` }
  if (!typeAllows(ctx, BINDER_DUPLICATE.id, binder.pageType)) return typeLeavesOut(BINDER_DUPLICATE.id)
  const lone = { id: holder.id, lineup: [shownLineupOf(binder)] }
  const done = duplicatedBinder(ctx.catalog, lone, entry, titled(binder.title), ctx.newId)
  if ("declined" in done) return done
  const copy = findBinder(done.book, done.binder)
  return placed(copy === NO_BINDER ? undefined : copy)
}

// 書庫ホームかフォルダの直下のブック entry を、同じフォルダ holder のすぐ後ろに写した書庫（名前は titled が番号を付ける）。
// 中身を組めない・中の参照エントリの指す先がもう指せない（ゴミ箱・読めない物のフォルダに居るなど）・ページのタイプが複製を外していれば断る
function copiedBook(
  library: Library,
  entry: string,
  holder: string,
  titled: (title: string) => string,
  ctx: ActionContext,
): Copied {
  const source = bookOf(library, entry)
  if (!source) return { declined: `entry: book ${idInText(entry)} holds something that cannot be read` }
  // 隠しページは写さないので、確かめもしない
  for (const e of shownLineupOf(source).lineup) {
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
  const copy = duplicatedBook(ctx.catalog, source, titled(source.title), ctx.newId)
  if ("declined" in copy) return copy
  const added = withBook(library, copy)
  const at = (shownIndexOf(library.folders[holder]?.lineup ?? [], entry, library.pages) ?? -1) + 1
  const next = placedEntry(added, { kind: "book", id: copy.id }, holder, at)
  return isMoveRefusal(next) ? placeDeclined(next, copy.id, holder) : { next, result: { entry: copy.id } }
}

export const ENTRY_DUPLICATE = kit.defineAction({
  id: "entry-duplicate",
  aiDescription:
    "Duplicate a page or a binder (with its pages), in a book or not, or a book (with everything in it; its references point where the original's do): entry is its id. The copy goes right after it, in the same place (the same book, binder or folder), named after the original with a number (such as \"Plan 2\"). Everything in the copy gets new ids; the lock and notes or marks are not copied (a book's settings are). Returns the copy's id as entry. Refused for a folder, a book holding something that cannot be read or a reference that could not be placed now (such as to something in the trash), an entry in the trash, a page type whose pages cannot be duplicated or that leaves page-duplicate (binder-duplicate for a binder) out, or a binder holding a page that cannot be duplicated or read; refused (with a reason) for a page holding an item that cannot be copied.",
  title: "Duplicate",
  target: "library",
  permissionScope: { entry: "entry", where: "copy" },
  args: z.strictObject({ entry: z.string().min(1) }),
  run: (library, args, ctx) => {
    const book = bookHolding(library, args.entry)
    if (!book) {
      const holder = shownPlaceOf(library, args.entry)?.holder
      return holder?.folderRole === "binder"
        ? copiedInOutsideBinder(library, holder.id, args.entry, ctx)
        : copiedOutsideBooks(library, args.entry, ctx)
    }
    // ブックの中の物は、本体のアクションをアクションデリゲートで行う
    const binder = library.folders[args.entry]?.folderRole === "binder"
    const done = binder
      ? ctx.delegate.perform(book, BINDER_DUPLICATE.id, { binder: args.entry })
      : ctx.delegate.perform(book, PAGE_DUPLICATE.id, { page: args.entry })
    if (!done.ok) return delegatedDeclined(done, binder ? BINDER_DUPLICATE.id : PAGE_DUPLICATE.id)
    const made = done.result as { binder: string } | { page: string }
    return { next: withBook(library, done.next), result: { entry: "binder" in made ? made.binder : made.page } }
  },
})
