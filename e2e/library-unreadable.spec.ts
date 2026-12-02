// 書庫に出さない、読めないブックと読めないページ

import { drawingPage, testBook } from "../test/lineup"
import { expect, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { BOOK_SCREEN_DEF, urlCurrentScreen } from "./helpers/url"

test.describe("ブックごと読めないブック", () => {
  // 並びが並びの形でない（W005）ブック。読めない物のフォルダへ移り、書庫に入らない
  test.use({ books: [{ id: "broken-1", title: "壊れたブック", lineup: "no" }] })

  test("書庫の中身の一覧にもツリーにも出ない", async ({ page }) => {
    await page.goto("/")
    await page.bringToFront()
    await openLibraryScreen(page)
    const list = page.getByRole("list", { name: "書庫 の中身" })
    await expect(list.getByRole("button", { name: /ドキュメント/ })).toBeVisible()
    await expect(list.getByRole("button", { name: /壊れたブック/ })).toHaveCount(0)
    await expect(
      page.getByRole("navigation", { name: "フォルダ" }).getByRole("button", { name: /壊れたブック/ }),
    ).toHaveCount(0)
  })
})

test.describe("読めないページ", () => {
  // 今の機能台帳に無いタイプのページ（外したプラグインのページのつもり）。読めない物のフォルダへ移り、ブックには読めるページだけが残る
  const gone = {
    kind: "page",
    id: "gone-1",
    type: "@gone/plugin:sheet",
    title: "外したタイプ",
    paper: "@matomezu/base:a4",
    orientation: "landscape",
  }
  const mixed = testBook("mixed", "混ざったブック", [drawingPage("mixed-p1")])
  test.use({ books: [{ ...mixed, lineup: [...mixed.lineup, gone] }] })

  test("書庫のブックの中身に出ず、ブックのページタブにも出ない", async ({ page }) => {
    await page.goto("/")
    await page.bringToFront()
    await openLibraryScreen(page)
    await page
      .getByRole("navigation", { name: "フォルダ" })
      .getByRole("button", { name: "混ざったブック", exact: true })
      .click()
    const list = page.getByRole("list", { name: "混ざったブック の中身" })
    await expect(list.getByRole("button")).toHaveCount(1)
    await expect(list.getByRole("button", { name: /外したタイプ/ })).toHaveCount(0)
    await list.getByRole("button").first().dblclick()
    await expect.poll(() => urlCurrentScreen(page)).toBe(BOOK_SCREEN_DEF)
    await expect(page.getByRole("tab")).toHaveCount(1)
  })
})
