// ブックを変える: 基本設定のダイアログをブックのタブで開くコマンド（ブックの名前と設定の項目を変えるアクション book-update は plugins/base/book-settings）と、
// アクション pages-update（ブックのページの設定の項目を、まとめて変える）。テーマと紙の色はページの設定の項目（look.ts）で、選んだタイプのページだけが持つ

import { z } from "zod"
import { findPage, NO_PAGE, pagesOf, putPage } from "../../../core/book"
import { idInText } from "../../../core/id-in-text"
import { BOOK_UPDATE, settingsIdShape, settleBook } from "../book-settings"
import { kit } from "../kit"
import { BOOK_LOCK, BOOK_UNLOCK } from "../lock"
import { PAGE_BOOK_SETTINGS_DIALOG } from "../pages/commands"
import { problemDeclined } from "../pages/page-declined"
import { pageProblems } from "../pages/page-problems"
import { hasOpenedPage } from "../utils/opened-page"
import { withPageSettings } from "./page-settings"

export { PAGE_PAPER_COLOR, PAGE_THEME, pageTheme } from "./look"

export { resolveTokens } from "./tokens"

const PAGES_ARGS = z.strictObject({
  pages: z.union([z.literal("all"), z.array(z.string().min(1)).min(1)]), // 変えるページ: ブックの全部（all）か、ページの id の並び
  // ページの設定の項目（項目の id → 値。null は消す。形はタイプが決め、AI にはページのタイプの全文で見せる）
  settings: z
    .record(z.string(), z.unknown())
    .describe(
      "The page settings (setting id → value; null resets one): the settings each page type has, and their shapes, are settings in the page type, read with actions ids [the page type's id]",
    ),
})

// ブックのページの設定の項目を、まとめて変える。変えるのは、認可ステップにもページのタイプにも止められず（ctx.permittedPages。ロックしたページは認可ステップが止める）、
// 渡した項目を全部持ち、値が合うタイプのページだけで、ほかのページ（項目を選んでいないタイプ・そのタイプで使えないテーマなど）は変えずに飛ばす。
// 変えたページは整え（settleBook）、変えたページに問題が出れば断る。1 枚も変えられなければ断る
export const PAGES_UPDATE = kit.defineAction({
  id: "pages-update",
  attach: { books: true },
  aiDescription:
    'Change the page settings of many pages of a book at once (such as @matomezu/base:page-theme and @matomezu/base:page-paper-color): pages is "all" or the ids of the pages, settings the values keyed by the setting\'s id (null removes one). A page is changed only when nothing stops this action on it (a page that a permission stops, such as a locked page, is left as it is), its page type has every given setting and takes the values (a theme must be one its page type lists); the other pages are left as they are. Returns updated (the ids of the pages changed) and skipped (the ids left as they were). Denied when a permission stops every page named; refused when no page can be changed, or for a page id not in the book.',
  title: "Change pages",
  target: "book",
  permissionScope: { pages: "pages", denied: "skip" },
  args: PAGES_ARGS,
  argsShapeFor: (_, catalog) => z.object({ settings: settingsIdShape(catalog) }),
  run: (book, args, ctx) => {
    const missing = args.pages === "all" ? [] : args.pages.filter(id => findPage(book, id) === NO_PAGE)
    if (missing.length > 0) return { declined: `no such page in the book: ${missing.map(idInText).join(", ")}` }
    const targets = pagesOf(book).filter(p => args.pages === "all" || args.pages.includes(p.id))
    let next = book
    const updated: string[] = []
    const skipped: string[] = []
    const permitted = new Set(ctx.permittedPages)
    for (const page of targets) {
      const changed = permitted.has(page.id) ? withPageSettings(ctx.catalog, page, args.settings) : null
      if (!changed || "declined" in changed) {
        skipped.push(page.id)
        continue
      }
      next = putPage(next, changed)
      updated.push(page.id)
    }
    if (updated.length === 0)
      return {
        declined:
          "no page can be changed: a permission stops each, or its page type lacks a setting given or does not take its value",
      }
    const settled = settleBook(ctx.catalog, next)
    const [problem] = pageProblems(ctx.catalog, settled, updated)
    if (problem)
      return {
        declined: `${problemDeclined(ctx.catalog, problem.problem).declined} (page ${idInText(problem.page.id)})`,
      }
    return { next: settled, result: { updated, skipped } }
  },
})

// ブックの設定を、基本設定のダイアログのブックのタブで開く（ページを開いていれば、ページのタブも出す）
export const BOOK_SETTINGS = kit.defineCommand({
  id: "book-settings",
  performs: [BOOK_UPDATE.id, PAGES_UPDATE.id, BOOK_LOCK.id, BOOK_UNLOCK.id],
  permissionScope: "book",
  title: "Book settings…",
  run: (ctx, a) =>
    a.openDialog(
      PAGE_BOOK_SETTINGS_DIALOG.id,
      hasOpenedPage(ctx) ? { tab: "book", page: ctx.page.id } : { tab: "book" },
    ),
  when: () => true,
})
export { DIAGRAM_THEME_TYPE, DOCUMENT_THEME_TYPE, THEME_TYPES_CHECK, themeFits, themesFor } from "./theme-types"
