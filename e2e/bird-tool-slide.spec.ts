// スライドのページの道具: 選択・ハンド・鳥の組。鳥で描画シェイプを押すと、そばに AI に伝えるスタンドが出る。ハンドで紙をずらせる
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, joinedAiAuth, test } from "./fixtures"
import { tellStand } from "./helpers/note"
import { picker, pickTool, switchTool } from "./helpers/tool-picker"
import { openFirstBook } from "./helpers/url"

test.use({
  books: [
    testBook("b1", "スライド", [
      testBinder(
        "b1-slides",
        "スライド",
        SLIDE,
        withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
          {
            id: "t1",
            x: 80,
            y: 60,
            item: "@matomezu/slide:slide-text",
            w: 400,
            h: 80,
            props: { text: "見出し", fontSize: 48 },
          },
        ]),
      ),
    ]),
  ],
})

test("スライドのページでも右プレスメニューに選択・ハンド・鳥が出る。鳥で文字枠を押すとそばにスタンドが出て、ハンドでは紙をずらせる", async ({
  page,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  const text = page.locator('[data-stage] [data-item="t1"]').first()
  await expect(text).toBeVisible()
  const t = (await text.boundingBox())!
  await page.mouse.move(t.x + t.width + 100, t.y + t.height + 100)
  await page.keyboard.press("Space")
  await expect(picker(page).locator(":scope > button:not([data-menu-command])")).toHaveCount(3)
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
  await text.click()
  await expect(tellStand(page)).toBeVisible()
  await expect(text).not.toHaveAttribute("data-selected", "true")
  await page.keyboard.press("Escape")
  await expect(tellStand(page)).toHaveCount(0)

  // 紙がステージに収まっている間はずれないので、拡大してから
  const zoomed = (await text.boundingBox())!
  await page.mouse.move(zoomed.x + 20, zoomed.y + 20)
  await page.keyboard.down("Control")
  for (const _ of [1, 2, 3]) await page.mouse.wheel(0, -300)
  await page.keyboard.up("Control")
  await expect.poll(async () => (await text.boundingBox())!.width).toBeGreaterThan(zoomed.width * 1.5)
  await switchTool(page, "@matomezu/base:hand")
  const before = (await text.boundingBox())!
  await page.mouse.move(before.x + 20, before.y + 20)
  await page.mouse.down()
  await page.mouse.move(before.x + 80, before.y + 70, { steps: 5 })
  await page.mouse.up()
  const after = (await text.boundingBox())!
  expect(Math.round(after.x - before.x)).toBe(60)
  expect(Math.round(after.y - before.y)).toBe(50)
})
