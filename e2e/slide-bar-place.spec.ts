// スライドの選んだ物のバーは、つまみを隠さない: 吹き出しの尾が上に出ていれば本体の下に立ち、反対の側へ回ったときも尾の先を避ける
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { items, onPaper, paper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

const WIDE_WIDTH = 1280

const callout = (y: number, tail: { x: number; y: number }) => ({
  books: [
    testBook("b1", "スライド", [
      testBinder(
        "b1-slides",
        "スライド",
        SLIDE,
        withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
          {
            id: "c1",
            item: "@matomezu/slide:slide-callout",
            x: 440,
            y,
            w: 320,
            h: 110,
            props: { text: "ここを直す", tail },
          },
        ]),
      ),
    ]),
  ],
})

const zoomOf = async (page: Page) => (await paper(page).boundingBox())!.width / WIDE_WIDTH

// 本体の下寄りを押して選ぶ（本体の上が紙の外でも押せる所）
async function select(page: Page) {
  await openFirstBook(page)
  const box = (await items(page).first().boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.8)
  await expect(page.locator("[data-bar]")).toBeVisible()
}

const boxOf = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!

// バーと尾の先のつまみが重なっていない
async function expectApart(page: Page) {
  await expect
    .poll(async () => {
      const bar = await boxOf(page, "[data-bar]")
      const tip = await boxOf(page, "[data-point]")
      return bar.y + bar.height <= tip.y || tip.y + tip.height <= bar.y
    })
    .toBe(true)
}

// 尾の先を (dx, dy)（画面の px）引く
async function dragTip(page: Page, dx: number, dy: number) {
  const tip = await boxOf(page, "[data-point]")
  const from = { x: tip.x + tip.width / 2, y: tip.y + tip.height / 2 }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 })
  await page.mouse.up()
  return { x: from.x + dx, y: from.y + dy }
}

const barIsBelow = async (page: Page) => {
  const bar = await boxOf(page, "[data-bar]")
  const box = (await items(page).first().boundingBox())!
  return bar.y >= box.y + box.height
}

test.describe("尾が上", () => {
  test.use(callout(300, { x: 0.8, y: -0.25 }))
  test("バーは本体の下に立ち、尾の先のつまみを引ける。尾を下へ向けると、バーは本体の上へ戻る", async ({ page }) => {
    await select(page)
    await expect.poll(() => barIsBelow(page)).toBe(true)
    const to = await dragTip(page, -60, -30)
    await expect
      .poll(async () => {
        const tip = await boxOf(page, "[data-point]")
        return Math.hypot(tip.x + tip.width / 2 - to.x, tip.y + tip.height / 2 - to.y)
      })
      .toBeLessThan(2)
    await expect.poll(() => barIsBelow(page)).toBe(true)

    await dragTip(page, 0, 190 * (await zoomOf(page)) + 40)
    await expect.poll(() => barIsBelow(page)).toBe(false)
    await expectApart(page)
  })
})

test.describe("本体が画面の上の端にあり、尾が下", () => {
  test.use(callout(-65, { x: 0.6, y: 1.2 }))
  test("バーは本体の下へ回り、尾の先のつまみの下まで下がる", async ({ page }) => {
    await select(page)
    expect((await onPaper(page, 0, 0)).y).toBeGreaterThan(0)
    await expect.poll(() => barIsBelow(page)).toBe(true)
    await expectApart(page)
  })
})
