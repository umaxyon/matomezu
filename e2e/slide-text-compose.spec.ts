// スライドの文字枠に日本語を書いている間（変換を確定する前）も、枠が字に寄る
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { imeCompose } from "./helpers/ime"
import { onPaper, zoomOf } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

const TEXT = "@matomezu/slide:slide-text"

// 箱のある文字枠 boxed と、折り返している文字枠 wrapped
const BOOK = testBook("b1", "スライド", [
  testBinder(
    "b1-slides",
    "スライド",
    SLIDE,
    withSlide(testPage(SLIDE, "p1", { title: "1" }), [
      { id: "boxed", x: 80, y: 60, item: TEXT, w: 74, h: 58, props: { text: "箱字", box: {} } },
      { id: "wrapped", x: 80, y: 200, item: TEXT, w: 100, h: 63, props: { text: "折り返している字" } },
    ]),
  ),
])

test.use({ books: [BOOK] })

const editor = (page: Page) => page.getByRole("textbox", { name: "文字枠", includeHidden: true })

async function sizeOf(page: Page, id: string) {
  const z = await zoomOf(page)
  const box = (await page.locator(`[data-item="${id}"]`).boundingBox())!
  return { w: Math.round(box.width / z), h: Math.round(box.height / z) }
}

test("置いたばかりの文字枠は、変換中の字の幅に広がり、変換をやめると戻り、確定した字に寄る", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "文字枠")
  const at = await onPaper(page, 80, 400)
  await page.mouse.click(at.x, at.y)
  const width = () => editor(page).evaluate(el => el.clientWidth)
  const clipped = () => editor(page).evaluate(el => el.scrollWidth > el.clientWidth + 1)
  await expect.poll(width).toBe(12)
  await imeCompose(page, "にほんごの")
  await expect.poll(width).toBeGreaterThan(110)
  expect(await clipped()).toBe(false)
  await imeCompose(page, "")
  await expect.poll(width).toBe(12)
  await imeCompose(page, "にほんごのじ")
  await expect.poll(width).toBeGreaterThan(130)
  await page.keyboard.insertText("日本")
  await expect.poll(width).toBeLessThan(60)
  expect(await clipped()).toBe(false)
})

test("箱のある文字枠は変換中も幅が広がり、折り返している文字枠は幅を変えずに高さだけ広がる", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  const boxed = await sizeOf(page, "boxed")
  await page.locator('[data-item="boxed"]').dblclick()
  await expect(editor(page)).toBeFocused()
  await imeCompose(page, "へんかんちゅう")
  await expect.poll(async () => (await sizeOf(page, "boxed")).w).toBeGreaterThan(boxed.w + 120)
  await page.keyboard.insertText("変換")
  await page.mouse.click(1, 1)
  const wrapped = await sizeOf(page, "wrapped")
  await page.locator('[data-item="wrapped"]').dblclick()
  await expect(editor(page)).toBeFocused()
  await imeCompose(page, "へんかんちゅうのじ")
  await expect.poll(async () => (await sizeOf(page, "wrapped")).h).toBeGreaterThan(wrapped.h + 50)
  expect((await sizeOf(page, "wrapped")).w).toBe(wrapped.w)
})
