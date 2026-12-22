import { drawingPage, testBook } from "../test/lineup"
import { expect, test } from "./fixtures"
import { openFirstBook } from "./helpers/url"

test.use({
  books: [
    testBook("b1", "構成図", [
      drawingPage("p1", {
        items: [
          {
            id: "outer",
            item: "@matomezu/box:shape-nest-box",
            x: 180,
            y: 160,
            w: 300,
            h: 180,
            props: { color: "#19835b", fillMode: "outline", vAlign: "top" },
            blocks: [{ id: "caption", text: "Public subnet" }],
            shapes: [
              {
                id: "server",
                item: "@matomezu/box:shape-nest-box",
                x: 90,
                y: 60,
                w: 120,
                h: 60,
                props: {},
                blocks: [{ id: "web", text: "Web" }],
              },
            ],
          },
        ],
      }),
    ]),
  ],
})

test("内包ボックスで文字を追加中に右下へ置き、余白を狭くし、箱全体を上に戻す", async ({ page }, info) => {
  await openFirstBook(page)
  const box = page.locator("[data-valign]").first()
  const caption = page.locator('[data-block="caption"]')
  const child = page.locator('[data-block="web"]')
  await caption.click()
  await page.getByRole("button", { name: "文追加" }).click()
  await page.keyboard.type("172.16.0.0/24")
  const choose = async (name: string, value: string) => {
    await page.getByRole("button", { name }).click()
    await page.getByRole("menuitemradio", { name: value, exact: true }).click()
  }
  await choose("横の寄せ", "右")
  await choose("縦の位置", "下")
  await page.keyboard.press("Escape")
  const ip = box.locator("[data-block]").last()
  await expect(ip).toHaveText("172.16.0.0/24")
  await expect(ip).toHaveAttribute("data-align", "right")
  await expect(box.locator("hr")).toHaveCount(0)
  expect((await ip.boundingBox())!.y).toBeGreaterThan((await child.boundingBox())!.y)
  await page.getByRole("button", { name: "ボックスの設定" }).click()
  const dialog = page.getByRole("dialog", { name: "ボックスの編集" })
  await dialog.getByText("狭い").click()
  await expect(box).toHaveCSS("padding", "3px 5px")
  await dialog.screenshot({ path: info.outputPath("padding.png") })
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  await expect(box).toHaveCSS("padding", "3px 5px")
  await ip.click()
  await expect(page.getByRole("toolbar", { name: "ブロックを変える" })).toBeVisible()
  await page.screenshot({ path: info.outputPath("position.png") })
  await box.click({ position: { x: 35, y: 45 } })
  await expect(page.getByRole("toolbar", { name: "ボックスを変える" })).toBeVisible()
  await choose("縦の位置", "上")
  await expect(box.locator("hr")).toHaveCount(1)
  expect((await ip.boundingBox())!.y).toBeLessThan((await child.boundingBox())!.y)
})
