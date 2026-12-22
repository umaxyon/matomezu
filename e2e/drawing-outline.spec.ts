import { drawingPage, testBook } from "../test/lineup"
import { expect, test } from "./fixtures"
import { rightSidePanel } from "./helpers/side-panel"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

test.use({
  books: [
    testBook("b1", "構成図", [
      drawingPage("p1", {
        items: [
          {
            id: "outer",
            item: "@matomezu/box:shape-nest-box",
            x: 60,
            y: 90,
            w: 280,
            h: 185,
            props: { color: "#19835b" },
            blocks: [{ id: "caption", text: "VPC　東京リージョンのネットワーク構成と接続先" }],
            shapes: [
              {
                id: "inner",
                item: "@matomezu/box:shape-nest-box",
                x: 25,
                y: 76,
                w: 225,
                h: 76,
                props: { color: "#bfdbfe" },
                blocks: [{ id: "name", text: "サブネット" }],
              },
            ],
          },
        ],
      }),
    ]),
  ],
})

test("内包ボックスの枠線を変えても文字と子の位置は同じで、取消・確定・印刷・HTML にも反映する", {
  tag: "@chromium",
}, async ({ page, context }) => {
  await openFirstBook(page)
  const box = page.locator("[data-valign]").first()
  const inner = page.locator("[data-valign]").nth(1)
  const layout = async () => [
    await box.boundingBox(),
    await inner.boundingBox(),
    await box.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return Array.from(range.getClientRects(), r => [r.x, r.y, r.width, r.height])
    }),
  ]
  const dialog = page.getByRole("dialog", { name: "ボックスの編集" })
  const settings = page.getByRole("button", { name: "ボックスの設定" })
  await expect(box).toHaveCSS("background-color", "rgb(25, 131, 91)")
  await box.click({ position: { x: 18, y: 12 } })
  await settings.click()
  const before = await layout()
  await dialog.getByText("枠線だけ").click()
  await expect(dialog.getByRole("radio", { name: "1 px" })).toBeChecked()
  for (const width of [1, 2, 3, 4]) {
    await dialog.getByText(`${width} px`).click()
    await expect.poll(() => box.evaluate(el => getComputedStyle(el, "::after").borderTopWidth)).toBe(`${width}px`)
    expect(await layout()).toEqual(before)
  }
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  await expect(box).toHaveCSS("background-color", "rgb(25, 131, 91)")
  await settings.click()
  await dialog.getByText("枠線だけ").click()
  await dialog.getByText("3 px").click()
  await expect(box).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  await settings.click()
  await expect(dialog.getByRole("radio", { name: "3 px" })).toBeChecked()
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  await pickFromMenu(page, "印刷プレビュー")
  const sheet = page.locator("[data-sheet]").first()
  await expect(sheet).toBeVisible()
  const line = (el: Element) => getComputedStyle(el, "::after").borderTop
  await expect.poll(() => sheet.locator("[data-valign]").first().evaluate(line)).toBe("3px solid rgb(25, 131, 91)")
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    rightSidePanel(page).getByRole("button", { name: "HTML で書き出す" }).click(),
  ])
  const file = test.info().outputPath("outline.html")
  await download.saveAs(file)
  const viewer = await context.newPage()
  await viewer.goto(`file://${file}`)
  const exported = viewer.locator("[data-valign]").first()
  await expect(exported).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  expect(await exported.evaluate(line)).toBe("3px solid rgb(25, 131, 91)")
})
