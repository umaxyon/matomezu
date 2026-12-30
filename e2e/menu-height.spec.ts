// 右クリックのメニューの高さ: 窓に入るなら、どこで開いても全部の行を見せ（空きが足りなければ位置をずらす）、
// 窓に入りきらないときだけ縦にスクロールし、最後の行まで届く
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { items } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

// 重なり順の行もある、行の多いメニューを開く図形。上・真ん中・下に置く
const ellipse = (id: string, y: number) => ({
  id,
  x: 500,
  y,
  item: "@matomezu/slide:slide-ellipse",
  w: 200,
  h: 100,
  props: { fill: "#f6c177", stroke: "#286983", width: 3 },
})

test.use({
  books: [
    testBook("b1", "スライド", [
      testBinder(
        "b1-slides",
        "スライド",
        SLIDE,
        withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
          ellipse("top", 20),
          ellipse("middle", 310),
          ellipse("bottom", 600),
        ]),
      ),
    ]),
  ],
})

const menu = (page: Page) => page.getByRole("menu")

async function menuBox(page: Page) {
  await expect(menu(page)).toBeVisible()
  const box = await menu(page).boundingBox()
  if (!box) throw new Error("メニューが見えない")
  return box
}

const scrolls = (page: Page) => menu(page).evaluate(el => el.scrollHeight > el.clientHeight)

test("窓に入るメニューは、上・真ん中・下のどこで開いても、全部の行が見える", async ({ page }) => {
  await openFirstBook(page)
  for (const [i, name] of ["top", "middle", "bottom"].entries()) {
    await items(page).nth(i).click({ button: "right" })
    const box = await menuBox(page)
    // 前の高さの上限（300px）には入らない
    expect(box.height).toBeGreaterThan(300)
    expect(await scrolls(page)).toBe(false)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(800)
    await expect(menu(page).getByRole("menuitem").first()).toBeInViewport({ ratio: 1 })
    await expect(menu(page).getByRole("menuitem").last()).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: `test-results/menu-height-${name}.png` })
    await page.keyboard.press("Escape")
    await expect(menu(page)).toHaveCount(0)
  }
})

test("窓に入りきらないメニューは、窓の高さで止まってスクロールし、最後の行まで届く", async ({ page }) => {
  await openFirstBook(page)
  await page.setViewportSize({ width: 1280, height: 300 })
  await items(page).nth(1).click({ button: "right" })
  const box = await menuBox(page)
  expect(box.y).toBe(0)
  expect(box.height).toBe(300)
  expect(await scrolls(page)).toBe(true)
  await page.screenshot({ path: "test-results/menu-height-low.png" })
  await page.mouse.move(box.x + 20, 130)
  await page.mouse.wheel(0, 2000)
  await expect(menu(page).getByRole("menuitem").last()).toBeInViewport({ ratio: 1 })
})
