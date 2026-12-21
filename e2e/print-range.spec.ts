// 印刷範囲: ページのタブの右クリックの「印刷プレビュー」で、その物だけを並べた印刷プレビューを開き、右サイドパネルの印刷範囲のチェックで選び直す
import { NEST_BOX } from "../test/boxes"
import { drawingPage, SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { rightSidePanel } from "./helpers/side-panel"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

const slide = (id: string, title: string) =>
  withSlide(testPage(SLIDE, id, { title }), [
    { id: `${id}-t`, x: 80, y: 60, item: "@matomezu/slide:slide-text", w: 500, h: 80, props: { text: title } },
  ])

test.use({
  books: [
    testBook("b1", "設計", [
      drawingPage("d1", {
        title: "概要",
        items: [{ id: "n1", item: NEST_BOX, x: 40, y: 40, w: 100, h: 64, props: {} }],
      }),
      testBinder("f1", "スライド", SLIDE, slide("s1", "一枚目"), slide("s2", "二枚目")),
    ]),
  ],
})

const sheets = (page: Page) => page.locator("[data-sheet]")

test("バインダのタブの右クリックの「印刷プレビュー」で、そのバインダの紙だけを並べ、番号は範囲の中で振る。範囲のチェックでページを足し、「全部を選ぶ」でブックの全部に戻す", async ({
  page,
}) => {
  await openFirstBook(page)
  await page.getByRole("tab", { name: "スライド" }).click({ button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "印刷プレビュー" }).click()
  const panel = rightSidePanel(page)
  await expect(panel).toContainText("印刷プレビュー")
  await expect(sheets(page)).toHaveCount(2)
  await expect(sheets(page).first()).toContainText("一枚目")
  await panel.getByRole("switch", { name: "ページ番号を入れる" }).click()
  await expect(sheets(page).last().locator("[data-sheet-number]")).toHaveText("2 / 2")

  const range = panel.getByRole("group", { name: "印刷範囲" })
  await expect(range.getByRole("checkbox", { name: "スライド" })).toBeChecked()
  await expect(range.getByRole("checkbox", { name: "概要" })).not.toBeChecked()
  await range.getByRole("checkbox", { name: "概要" }).check()
  await expect(sheets(page)).toHaveCount(3)
  await expect(sheets(page).last().locator("[data-sheet-number]")).toHaveText("3 / 3")
  const all = range.getByRole("button", { name: "全部を選ぶ" })
  await expect(all).toBeDisabled()

  // バインダを開いて 1 枚を外すと、バインダのチェックは一部だけの印になり、「全部を選ぶ」で戻す
  await range.getByRole("button", { name: "スライド" }).click()
  await range.getByRole("checkbox", { name: "二枚目" }).uncheck()
  await expect(sheets(page)).toHaveCount(2)
  await expect(range.getByRole("checkbox", { name: "スライド" })).toHaveJSProperty("indeterminate", true)
  await all.click()
  await expect(sheets(page)).toHaveCount(3)

  // 外して閉じ、フッタメニューから開き直すと、印刷範囲は残らず、ブックの全部
  await range.getByRole("checkbox", { name: "概要" }).uncheck()
  await expect(sheets(page)).toHaveCount(2)
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-print-preview]")).toHaveCount(0)
  await pickFromMenu(page, "印刷プレビュー")
  await expect(sheets(page)).toHaveCount(3)
})

test.describe("印刷区画の境目をまたいだ箱", () => {
  test.use({
    books: [
      testBook("b1", "設計", [
        drawingPage("d1", {
          title: "概要",
          grows: "right-down",
          // 1 つ目の印刷区画の右の端（A4 横は幅 1123）をまたぐ箱
          items: [{ id: "n1", item: NEST_BOX, x: 1090, y: 200, w: 100, h: 64, props: {} }],
        }),
        testBinder("f1", "スライド", SLIDE, slide("s1", "一枚目"), slide("s2", "二枚目")),
      ]),
    ],
  })

  test("範囲の外にあれば印刷プレビューを開き、印刷プレビューの間に範囲へ入れると、直してほしいと知らせる右サイドパネルへ移る", async ({
    page,
  }) => {
    await openFirstBook(page)
    await page.getByRole("tab", { name: "スライド" }).click({ button: "right" })
    await page.getByRole("menu").getByRole("menuitem", { name: "印刷プレビュー" }).click()
    await expect(sheets(page)).toHaveCount(2)
    const panel = rightSidePanel(page)
    await panel.getByRole("group", { name: "印刷範囲" }).getByRole("checkbox", { name: "概要" }).click()
    await expect(panel).toContainText("印刷区画をまたいだボックスを直してください")
    await expect(page.locator("[data-print-preview]")).toHaveCount(0)
  })
})
