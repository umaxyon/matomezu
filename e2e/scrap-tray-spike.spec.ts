// 試し: 書庫のスクラップトレイのサムネイルからプレビューを開き、掴んで紙へ運んで置く
import { drawingPage, testBook } from "../test/lineup"
import { expect, test } from "./fixtures"
import { stillBox } from "./helpers/motion"
import { addBox, items, onPaper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

test.use({ books: [testBook("scrap-book", "まとめ図の構想", [drawingPage("scrap-page")])] })

test("サムネイル→プレビュー→ドラッグで置く", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await addBox(page, 200, 150, "元の箱")
  const empty = await onPaper(page, 700, 500)
  await page.mouse.click(empty.x, empty.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "スクラップを切り抜く" }).click()
  const cut = page.getByRole("dialog", { name: "スクラップを切り抜く" })
  await cut.getByRole("button", { name: "トレイに入れる" }).click()
  await expect(cut).toBeHidden()

  await page.getByRole("button", { name: "置き場所: 書庫" }).click()
  await stillBox(page.getByRole("navigation", { name: "フォルダ" }).first())
  await page
    .getByRole("list", { name: /の中身/ })
    .getByRole("button", { name: "スクラップトレイ", exact: true })
    .dblclick()
  const thumbs = page.locator("[data-scrap-thumb]")
  await expect(thumbs).toHaveCount(1)
  const before = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await thumbs.first().click()
  const dialog = page.getByRole("dialog")
  // 紙の外で離すとダイアログに戻る
  {
    const pic = (await dialog.locator("[data-scrap-preview-picture]").boundingBox())!
    await page.mouse.move(pic.x + pic.width / 2, pic.y + pic.height / 2)
    await page.mouse.down()
    await expect(dialog).toBeHidden()
    await page.mouse.move(5, 5, { steps: 4 })
    await page.mouse.up()
    await expect(dialog.getByRole("button", { name: "スクリーンに戻る" })).toBeVisible()
  }
  await expect(dialog.getByRole("button", { name: "スクリーンに戻る" })).toBeVisible()
  await expect(page.getByRole("navigation", { name: "フォルダ" })).toHaveCount(0)
  const pic = (await dialog.locator("[data-scrap-preview-picture]").boundingBox())!
  await page.mouse.move(pic.x + pic.width / 2, pic.y + pic.height / 2)
  await page.mouse.down()
  await expect(dialog).toBeHidden()
  const to = await onPaper(page, 300, 300)
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  const placed = items(page).filter({ has: page.locator('[data-scrap="shown"]') })
  await expect(placed).toHaveCount(1)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  // 倍率は開く前に戻る
  await expect
    .poll(async () => (await page.getByRole("img", { name: "紙" }).boundingBox())!.width)
    .toBeCloseTo(before.width, 0)
})
