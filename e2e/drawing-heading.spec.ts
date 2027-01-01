// 図面の見出し: 道具箱から置くとすぐ字を書き、改行で行を分け（幅では折り返さない）、角のつまみで字ごと大きさを変える
import { expect, type Page, test } from "./fixtures"
import { footerMenu, pickFooterMenuTool } from "./helpers/footer-menu"
import { imeCompose } from "./helpers/ime"
import { TO_TEXT_END } from "./helpers/keys"
import { items, onPaper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

const writer = (page: Page) => page.getByRole("textbox", { name: "見出し" })

async function appendOnSameLine(page: Page, text: string) {
  const input = writer(page)
  const before = (await input.boundingBox())!
  await page.keyboard.type(text)
  await expect.poll(async () => (await input.boundingBox())!.width).toBeGreaterThan(before.width)
  expect(Math.abs((await input.boundingBox())!.height - before.height)).toBeLessThan(1)
}

async function placeHeading(page: Page, text: string) {
  await pickFooterMenuTool(page, "見出し")
  const at = await onPaper(page, 200, 150)
  await page.mouse.click(at.x, at.y)
  await expect(writer(page)).toBeFocused()
  await page.keyboard.type(text)
  await page.keyboard.press("Escape")
  await expect(writer(page)).toBeHidden()
}

test("見出しを置くと、すぐ字を書く。Enter は改行で、Escape で書いた字のまま終え、置いた見出しを選んだまま。ダイアログは開かない", async ({
  page,
}) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "見出し")
  const at = await onPaper(page, 200, 150)
  await page.mouse.click(at.x, at.y)
  await expect(writer(page)).toBeFocused()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await appendOnSameLine(page, "あいうえ")
  const oneLine = (await writer(page).boundingBox())!.height
  await page.keyboard.press("Enter")
  await page.keyboard.type("問い合わせ")
  // 1 行の高さは見出しの最小の高さに切り上がるので、行数で比べる
  expect((await writer(page).boundingBox())!.height / oneLine).toBeCloseTo(2, 1)
  await page.keyboard.press("Escape")
  await expect(writer(page)).toBeHidden()
  const heading = items(page)
  await expect(heading).toHaveCount(1)
  await expect(heading).toHaveAttribute("data-selected", "true")
  await expect(heading).toContainText("あいうえ")
  await expect(heading).toContainText("問い合わせ")
  const box = (await heading.boundingBox())!
  // 2 行（字の大きさ 28 × 行の高さ 1.3 の 2 つ分）。拡大率に依らず、幅より高さで比べる
  expect(box.height).toBeGreaterThan(box.width * 0.4)
})

test("長い字でも折り返さず、幅が字に合わせて伸びる", async ({ page }) => {
  await openFirstBook(page)
  await placeHeading(page, "短い")
  const heading = items(page)
  const short = (await heading.boundingBox())!
  await heading.dblclick()
  await expect(writer(page)).toBeFocused()
  await page.keyboard.press(TO_TEXT_END)
  await appendOnSameLine(page, "見出しをずっと長く書き足していく")
  await page.keyboard.press("Escape")
  await expect(writer(page)).toBeHidden()
  await expect.poll(async () => (await heading.boundingBox())!.width).toBeGreaterThan(short.width * 4)
  expect(Math.abs((await heading.boundingBox())!.height - short.height)).toBeLessThan(1)
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("右下の角のつまみを広げると、字ごと大きくなる（高さも比で伸び、左上はそのまま）", async ({ page }) => {
  await openFirstBook(page)
  await placeHeading(page, "見出し")
  const heading = items(page)
  const before = (await heading.boundingBox())!
  const fontOf = () => heading.evaluate(el => Number.parseFloat(getComputedStyle(el.querySelector("div")!).fontSize))
  const fontBefore = await fontOf()
  const grip = (await heading.locator('[data-grip="bottom-right"]').boundingBox())!
  const x = grip.x + grip.width / 2
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + before.width, y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await heading.boundingBox())!.width).toBeGreaterThan(before.width * 1.8)
  const after = (await heading.boundingBox())!
  expect(after.height).toBeGreaterThan(before.height * 1.8)
  expect(Math.abs(after.x - before.x)).toBeLessThan(1)
  expect(Math.abs(after.y - before.y)).toBeLessThan(1)
  expect(await fontOf()).toBeGreaterThan(fontBefore * 1.8)
})

// 書いている間の枠は選択の枠 1 つだけで、書いている字の全部を囲む（入力Form は枠を持たず、選択の枠の要素と同じ大きさ。
// ブラウザは字の幅を字ごとに px へ丸めるので、幅は 5% までの差を許す）
async function expectOneFrame(page: Page) {
  const heading = items(page)
  await expect(heading).toHaveAttribute("data-selected", "true")
  await expect(heading).toHaveCSS("outline-style", "solid")
  await expect(writer(page)).toHaveCSS("outline-style", "none")
  await expect
    .poll(async () => {
      const frame = (await heading.boundingBox())!
      const input = (await writer(page).boundingBox())!
      return Math.max(
        Math.abs(frame.x - input.x),
        Math.abs(frame.y - input.y),
        Math.abs(frame.width - input.width) - input.width * 0.05,
        Math.abs(frame.height - input.height),
      )
    })
    .toBeLessThan(1.5)
}

test("書いている間の枠は 1 つだけで、置いた直後も、字と行を足しても、書き直しても、拡大しても字に合う", async ({
  page,
}) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "見出し")
  const at = await onPaper(page, 200, 150)
  await page.mouse.click(at.x, at.y)
  await expect(writer(page)).toBeFocused()
  await expectOneFrame(page)
  await appendOnSameLine(page, "aaaaa")
  await expectOneFrame(page)
  await page.keyboard.press("Enter")
  await page.keyboard.type("問い合わせの一覧")
  await expectOneFrame(page)
  await page.keyboard.press("Escape")
  await expect(writer(page)).toBeHidden()
  const before = (await items(page).boundingBox())!
  await footerMenu(page)
  await page.getByRole("button", { name: "拡大" }).first().click()
  await expect.poll(async () => (await items(page).boundingBox())!.width).toBeGreaterThan(before.width)
  await items(page).dblclick()
  await expect(writer(page)).toBeFocused()
  await page.keyboard.press(TO_TEXT_END)
  await appendOnSameLine(page, "をずっと長く書き足す")
  await expectOneFrame(page)
})

test("変換中の字にも書いている間の枠が合い、変換をやめると戻り、確定した字が残る", { tag: "@chromium" }, async ({
  page,
}) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "見出し")
  const at = await onPaper(page, 200, 150)
  await page.mouse.click(at.x, at.y)
  await expect(writer(page)).toBeFocused()
  await imeCompose(page, "ながいみだしをかいている")
  await expect(writer(page)).toHaveText("ながいみだしをかいている")
  await expectOneFrame(page)
  // 変換をやめると、枠も空の見出しの大きさへ戻る
  const composed = (await items(page).boundingBox())!.width
  await imeCompose(page, "")
  await expect.poll(async () => (await items(page).boundingBox())!.width).toBeLessThan(composed / 2)
  await imeCompose(page, "みだ")
  await imeCompose(page, "みだし")
  await page.keyboard.insertText("みだし")
  await expect(writer(page)).toHaveText("みだし")
  await expectOneFrame(page)
  await page.keyboard.press("Escape")
  await expect(writer(page)).toBeHidden()
  await expect(items(page)).toHaveText("みだし")
})

test("見出しを 2 つ置いても、2 つ目にも 1 つ目にも字を書け、Backspace で消せる", async ({ page }) => {
  await openFirstBook(page)
  await placeHeading(page, "work1")
  await pickFooterMenuTool(page, "見出し")
  const at = await onPaper(page, 200, 350)
  await page.mouse.click(at.x, at.y)
  await expect(writer(page)).toBeFocused()
  await page.keyboard.type("work2")
  await expect(writer(page)).toHaveText("work2")
  await page.keyboard.press("Backspace")
  await expect(writer(page)).toHaveText("work")
  await page.keyboard.type("3")
  await expect(writer(page)).toHaveText("work3")
  await page.keyboard.press("Escape")
  await expect(writer(page)).toBeHidden()

  await items(page).filter({ hasText: "work1" }).dblclick()
  await expect(writer(page)).toBeFocused()
  await page.keyboard.press(TO_TEXT_END)
  await page.keyboard.press("Backspace")
  await page.keyboard.press("Backspace")
  await page.keyboard.type("d")
  await expect(writer(page)).toHaveText("word")
  // 書いている途中でもう 1 つを押すと、書いた字はそのまま残る
  await items(page).filter({ hasText: "work3" }).click()
  await expect(writer(page)).toBeHidden()
  await expect(items(page)).toHaveText(["word", "work3"])
})
