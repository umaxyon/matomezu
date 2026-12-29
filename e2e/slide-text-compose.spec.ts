// スライドの文字枠に日本語を書いている間（変換を確定する前）も、枠が字に寄る
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { imeCompose } from "./helpers/ime"
import { onPaper, zoomOf } from "./helpers/paper"
import { selectText } from "./helpers/rich"
import { openFirstBook } from "./helpers/url"

const TEXT = "@matomezu/slide:slide-text"

// 箱のある文字枠 boxed と、折り返している文字枠 wrapped
const BOOK = testBook("b1", "スライド", [
  testBinder(
    "b1-slides",
    "スライド",
    SLIDE,
    withSlide(testPage(SLIDE, "p1", { title: "1" }), [
      {
        id: "tall",
        x: 480,
        y: 340,
        item: "@matomezu/slide:slide-callout",
        w: 110,
        h: 94,
        props: { text: "折り返しの字", fontSize: 20 },
      },
      {
        id: "bubble",
        x: 400,
        y: 160,
        item: "@matomezu/slide:slide-callout",
        w: 120,
        h: 60,
        props: { text: "matom", tail: { x: -1, y: 0.5 } },
      },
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

test("変換中に文の中を押しても、書いた字と編集が残って枠が字に合う。ドラッグとダブルクリックのあとの変換でも合い、外を押すと決まる", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "文字枠")
  const at = await onPaper(page, 80, 400)
  await page.mouse.click(at.x, at.y)
  const text = editor(page)
  // 枠の幅と字の幅が合っているか（はみ出しも、余りも無い）
  const fits = () =>
    text.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const zoom = el.getBoundingClientRect().width / el.clientWidth
      const spare = el.clientWidth - range.getBoundingClientRect().width / zoom
      return spare > -1 && spare < 6
    })
  const inText = async (rate: number) => {
    const box = (await text.boundingBox())!
    return { x: box.x + box.width * rate, y: box.y + box.height / 2 }
  }
  await page.keyboard.insertText("日本語の文字")
  await imeCompose(page, "へんかん")
  await expect(text).toHaveText("日本語の文字へんかん")
  await expect.poll(fits).toBe(true)

  const middle = await inText(0.25)
  await page.mouse.click(middle.x, middle.y)
  await expect(text).toBeFocused()
  await expect(text).toHaveText("日本語の文字へんかん")
  await expect.poll(fits).toBe(true)
  // CDP の変換は、OS の日本語入力と違って押しても確定しないので、同じ字で確定してから押し直す
  await page.keyboard.insertText("へんかん")
  await page.mouse.click(middle.x, middle.y)
  await expect(text).toBeFocused()
  await imeCompose(page, "なか")
  await expect(text).toHaveText(/^日.*なか.*へんかん$/)
  await expect.poll(fits).toBe(true)
  await page.keyboard.insertText("中")
  await expect.poll(fits).toBe(true)

  const from = await inText(0.02)
  const to = await inText(0.5)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  await expect(text).toBeFocused()
  await imeCompose(page, "え")
  await expect(text).toHaveText(/^え.*へんかん$/)
  await expect.poll(fits).toBe(true)
  await page.keyboard.insertText("絵")

  const word = await inText(0.7)
  await page.mouse.dblclick(word.x, word.y)
  await expect(text).toBeFocused()
  await imeCompose(page, "ご")
  await expect.poll(fits).toBe(true)
  const written = (await text.textContent())!
  const wide = (await text.boundingBox())!.width

  const outside = await onPaper(page, 700, 500)
  await page.mouse.click(outside.x, outside.y)
  await expect(text).toHaveCount(0)
  // 変換中のまま外を押しても、書いていた字が残り、枠もその字に合う
  const placed = page.locator("[data-item]").filter({ hasText: written })
  await expect(placed).toHaveCount(1)
  expect(Math.abs((await placed.boundingBox())!.width - wide)).toBeLessThan(2)
})

test("文字を全部消して確定すると、箱のある文字枠だけ残る", async ({ page }) => {
  await openFirstBook(page)
  const away = await onPaper(page, 700, 500)
  for (const id of ["boxed", "wrapped"]) {
    const frame = page.locator(`[data-item="${id}"]`)
    await frame.dblclick()
    await expect(editor(page)).toBeFocused()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.press("Backspace")
    await page.mouse.click(away.x, away.y)
    await expect(editor(page)).toHaveCount(0)
    if (id === "boxed") await expect(frame).toHaveText("")
    else await expect(frame).toHaveCount(0)
  }
})

test("文字枠を Shift を押しながらクリックすると、書いている途中でも書いた字が決まって選びに足され、字は選び広がらない", async ({
  page,
}) => {
  await openFirstBook(page)
  const [boxed, wrapped] = [page.locator('[data-item="boxed"]'), page.locator('[data-item="wrapped"]')]
  const chosenText = () => page.evaluate(() => getSelection()?.toString() ?? "")
  await boxed.click()
  await wrapped.click({ modifiers: ["Shift"] })
  await expect(page.locator("[data-group-edge]")).toHaveCount(4)
  expect(await chosenText()).toBe("")
  await boxed.dblclick()
  await page.keyboard.press("End")
  await page.keyboard.type("追記")
  await wrapped.click({ modifiers: ["Shift"] })
  await expect(editor(page)).toHaveCount(0)
  await expect(boxed).toContainText("追記")
  await expect(page.locator("[data-group-edge]")).toHaveCount(4)
  expect(await chosenText()).toBe("")
})

const calloutTip = (page: Page, id: string) =>
  page
    .locator(`[data-item="${id}"]`)
    .locator("polygon[mask]")
    .evaluate(el => {
      const polygon = el as SVGPolygonElement
      const point = polygon.points.getItem(0).matrixTransform(polygon.getScreenCTM()!)
      return [Math.round(point.x), Math.round(point.y)]
    })

test("吹き出しの尾の先は変換中も確定後も同じ所に残り、元に戻す・やり直しで枠と一緒に戻る", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  const input = page.getByRole("textbox", { name: "吹き出し", includeHidden: true })
  const bubble = page.locator('[data-item="bubble"]')
  const tip = () => calloutTip(page, "bubble")
  const original = await tip()
  const size = () => sizeOf(page, "bubble")
  const before = await size()
  await bubble.dblclick()
  await expect(input).toBeFocused()
  await page.keyboard.press("End")
  await imeCompose(page, "えずにじょいんして")
  await expect.poll(async () => (await size()).w).toBeGreaterThan(before.w)
  expect(await tip()).toEqual(original)
  await imeCompose(page, "")
  await expect.poll(size).toEqual(before)
  expect(await tip()).toEqual(original)
  await imeCompose(page, "えずにじょいんして")
  await page.keyboard.insertText("ezuに joinして")
  await page.mouse.click(1, 1)
  await expect(input).toHaveCount(0)
  const after = await size()
  expect(after.w).toBeGreaterThan(before.w)
  expect(await tip()).toEqual(original)
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(size).toEqual(before)
  expect(await tip()).toEqual(original)
  await page.keyboard.press("ControlOrMeta+Shift+z")
  await expect.poll(size).toEqual(after)
  expect(await tip()).toEqual(original)
  await bubble.dblclick()
  await expect(input).toBeFocused()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("Backspace")
  await expect.poll(async () => (await size()).w).toBeLessThan(before.w)
  expect(await tip()).toEqual(original)
  await page.mouse.click(1, 1)
  await expect(input).toHaveCount(0)
  expect(await tip()).toEqual(original)
})

test("折り返しで吹き出しが高くなっても、既定の尾の先が動かない", { tag: "@chromium" }, async ({ page }) => {
  await openFirstBook(page)
  const original = await calloutTip(page, "tall")
  const before = await sizeOf(page, "tall")
  await page.locator('[data-item="tall"]').dblclick()
  const input = page.getByRole("textbox", { name: "吹き出し", includeHidden: true })
  await expect(input).toBeFocused()
  await page.keyboard.press("ControlOrMeta+End")
  await imeCompose(page, "あいうえおかきくけこさしすせそ")
  await expect.poll(async () => (await sizeOf(page, "tall")).h).toBeGreaterThan(before.h)
  // 枠が指した点を覆うと尾は隠れ、点が外に出れば同じ位置に現れる
  await expect(page.locator('[data-item="tall"] polygon[mask]')).toHaveCount(0)
  await imeCompose(page, "あいうえお")
  await expect.poll(async () => (await sizeOf(page, "tall")).h).toBeGreaterThan(before.h)
  expect(await calloutTip(page, "tall")).toEqual(original)
  await page.keyboard.insertText("日本語の文")
  await selectText(input, 0, 2)
  const bar = page.getByRole("toolbar", { name: "文字の装飾", includeHidden: true })
  await bar.getByRole("button", { name: "太字", includeHidden: true }).click()
  await expect(input.locator("[data-bold]")).toHaveCount(1)
  await page.mouse.click(1, 1)
  await expect(input).toHaveCount(0)
  const after = await sizeOf(page, "tall")
  expect(after.w).toBe(before.w)
  expect(after.h).toBeGreaterThan(before.h)
  expect(await calloutTip(page, "tall")).toEqual(original)
})
