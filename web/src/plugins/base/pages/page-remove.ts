// ページを消す: アクション page-remove（ページの中のアイテムと線もいっしょに消える。最後の 1 枚も消せる。バインダの最後の 1 枚を消しても、バインダは残る）
import { z } from "zod"
import { findPage, NO_PAGE } from "../../../core/book"
import type { Declined } from "../../../core/def/action"
import { idInText } from "../../../core/id-in-text"
import { kit } from "../kit"
import { removePage } from "../utils/lineup"

// ブックの外のバインダ binder から 1 枚消してよいか: 最後の 1 枚でないとき（ブックの外のバインダは空にならない。バインダごとゴミ箱に入れる）
export const leavesOutsideBinder = (binder: { lineup: readonly unknown[] }): boolean => binder.lineup.length > 1

const ARGS = z.strictObject({ page: z.string().min(1) })

// ページ page を消す（無いページなら断る）。開いていたステージは隣のページを開く（core/stage.ts の followBook）
export const PAGE_REMOVE = kit.defineAction({
  id: "page-remove",
  attach: { books: true },
  aiDescription:
    "Remove a page with everything on it (it cannot be undone). The last page can be removed too; the book then has no pages. Removing the last page of a binder leaves the binder, empty.",
  title: "Remove page",
  target: "book",
  args: ARGS,
  permissionScope: { page: "page" },
  run: (book, args) => {
    if (findPage(book, args.page) === NO_PAGE)
      return { declined: `page: there is no page ${idInText(args.page)} in this book` } as Declined
    return { next: removePage(book, args.page), result: {} }
  },
})
