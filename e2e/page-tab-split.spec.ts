// ページタブの右クリックの「分割で開く」: 今のページを残して、隣のステージにそのページを開く。もう分けていれば、隣のステージのページを替える。
// 呼んだステージと、隣のステージに開いているページのタブには出さない
import { drawingPage, testBook } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { onPaper } from "./helpers/paper"
import { bookScreenUrl, CONTROL_CENTER_URL, openFirstBook } from "./helpers/url"

test.use({
  books: [
    testBook("b1", "図面", [
      drawingPage("p1", { title: "ページ 1" }),
      drawingPage("p2", { title: "ページ 2" }),
      drawingPage("p3", { title: "ページ 3" }),
    ]),
  ],
})

const bars = (page: Page) => page.getByRole("tablist", { name: "図面" })
const tab = (page: Page, stage: number, name: string) => bars(page).nth(stage).getByRole("tab", { name })
const row = (page: Page) => page.getByRole("menuitem", { name: "分割で開く" })
const splitFrom = async (page: Page, stage: number, name: string) => {
  await tab(page, stage, name).click({ button: "right" })
  await row(page).click()
}
// タブの右クリックのメニューに「分割で開く」が出ないことを確かめて、メニューを閉じる
const expectNoRow = async (page: Page, stage: number, name: string) => {
  await tab(page, stage, name).click({ button: "right" })
  await expect(page.getByRole("menuitem", { name: "複製" })).toBeVisible()
  await expect(row(page)).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
}
const expectOpened = (page: Page, stage: number, name: string) =>
  expect(tab(page, stage, name)).toHaveAttribute("aria-selected", "true")

test("開いていないページのタブから隣のステージに開き、分けたあとはどちらのステージからも隣のページを替える", async ({
  page,
}) => {
  await openFirstBook(page)
  await expectNoRow(page, 0, "ページ 1")
  await splitFrom(page, 0, "ページ 2")
  await expect(bars(page)).toHaveCount(2)
  await expectOpened(page, 0, "ページ 1")
  await expectOpened(page, 1, "ページ 2")
  // 隣のステージに開いているページには出さない
  await expectNoRow(page, 0, "ページ 2")
  await expectNoRow(page, 1, "ページ 1")
  await splitFrom(page, 0, "ページ 3")
  await expectOpened(page, 0, "ページ 1")
  await expectOpened(page, 1, "ページ 3")
  // 右のステージのタブからは、左のステージに開く
  await splitFrom(page, 1, "ページ 2")
  await expectOpened(page, 0, "ページ 2")
  await expectOpened(page, 1, "ページ 3")
  await expect(bars(page)).toHaveCount(2)
})

test("行は右プレスメニューの下に罫線で挟んで出し、開いているページでは罫線を重ねない。紙の右クリックには出さない", async ({
  page,
}) => {
  await openFirstBook(page)
  const kinds = () =>
    page
      .getByRole("menu")
      .locator('[role="menuitem"], [role="separator"], hr')
      .evaluateAll(els => els.map(el => (el.getAttribute("role") === "menuitem" ? (el.textContent ?? "") : "-")))
  await tab(page, 0, "ページ 2").click({ button: "right" })
  await expect(row(page)).toBeVisible()
  const shown = await kinds()
  const at = shown.findIndex(t => t.includes("分割で開く"))
  expect(shown.slice(at - 1, at + 2).map(t => (t === "-" ? t : "行"))).toEqual(["-", "行", "-"])
  expect(shown[at - 2]).toContain("右プレスメニュー")
  expect(shown[at + 2]).toContain("複製")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
  await tab(page, 0, "ページ 1").click({ button: "right" })
  await expect(page.getByRole("menuitem", { name: "複製" })).toBeVisible()
  expect((await kinds()).join("/")).not.toContain("-/-")
  await page.keyboard.press("Escape")
  const { x, y } = await onPaper(page, 500, 400)
  await page.mouse.click(x, y, { button: "right" })
  await expect(page.getByRole("menuitem").first()).toBeVisible()
  await expect(row(page)).toHaveCount(0)
})

test("ステージを広げている間に押すと、分割に戻して隣のステージに見せる", async ({ page }) => {
  await openFirstBook(page)
  await splitFrom(page, 0, "ページ 2")
  await expectOpened(page, 1, "ページ 2")
  await page.getByRole("button", { name: "ステージを広げる" }).first().click()
  await expect(page.locator("[data-divider]")).toHaveCount(0)
  await splitFrom(page, 0, "ページ 3")
  await expect(page.locator("[data-divider]")).toHaveCount(1)
  await expectOpened(page, 1, "ページ 3")
})

test("コントロールセンターの下に半分で出したブックスクリーンでも、その中を左右に分けて開く", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(CONTROL_CENTER_URL)
  await openLibraryScreen(page)
  const library = page.getByRole("list", { name: "書庫 の中身" })
  await library.getByRole("button", { name: "図面" }).click({ button: "right" })
  await page.getByRole("menuitem", { name: /^分割で開く/ }).click()
  await expect(bars(page)).toHaveCount(1)
  await splitFrom(page, 0, "ページ 2")
  await expect(bars(page)).toHaveCount(2)
  await expectOpened(page, 0, "ページ 1")
  await expectOpened(page, 1, "ページ 2")
  await expect(library).toBeVisible()
})

test("ビジターの窓でも、見え方を変えるだけなので隣のステージに開ける", async ({ newVisitorPage }) => {
  const v = await newVisitorPage()
  await v.goto(bookScreenUrl("b1", "p1"))
  await splitFrom(v, 0, "ページ 2")
  await expect(bars(v)).toHaveCount(2)
  await expectOpened(v, 0, "ページ 1")
  await expectOpened(v, 1, "ページ 2")
})
