// ページを動かす: アクション page-move（同じブックかバインダの中で並びを入れ替える。ページの中身は変わらない）。
// 並びに直に入っているページはブックの並びの中、バインダの中のページはそのバインダの中で動く（ブックやバインダをまたいでは動かさない）
import { z } from "zod"
import { findPage, NO_PAGE } from "../../../core/book"
import type { Declined } from "../../../core/def/action"
import { idInText } from "../../../core/id-in-text"
import { kit } from "../kit"
import { moveEntry, siblingsOf } from "../utils/lineup"

const ARGS = z.strictObject({ page: z.string().min(1), index: z.number().int().min(0).optional() })

// ページ page を、同じブックかバインダの中の、page を除いて数えた index 番目に動かす（index が無ければ末尾）。無いページ・並びの外の index・今と同じ所は断る
export const PAGE_MOVE = kit.defineAction({
  id: "page-move",
  attach: { books: true },
  aiDescription:
    "Move a page to index among the entries of the place it is in, counted without the moved page (the end without it): a page outside binders moves in the book's lineup (which reorders the page tabs; a binder counts as one entry), a page in a binder moves inside that binder. Returns nothing. Refused for a page not in the book, an index past the end, or when the page would stay where it is. Not allowed (not-allowed) for a page whose page type leaves this action out.",
  title: "Move page",
  target: "book",
  args: ARGS,
  permissionScope: { entry: "page" },
  run: (book, args) => {
    if (findPage(book, args.page) === NO_PAGE)
      return { declined: `page: there is no page ${idInText(args.page)} in this book` } as Declined
    const siblings = siblingsOf(book, args.page)
    const ids = siblings.map(e => e.id)
    const from = ids.indexOf(args.page)
    const to = args.index ?? ids.length - 1
    if (to > ids.length - 1 || to === from)
      return {
        declined:
          to > ids.length - 1
            ? `index: past the end (at most ${ids.length - 1})`
            : `index: page ${idInText(args.page)} is at ${to} already`,
      } as Declined
    return { next: moveEntry(book, args.page, to), result: {} }
  },
})
