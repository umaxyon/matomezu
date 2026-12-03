// 画面の字のドラッグ: 選んだ字の上を押して引いても、ブラウザの HTML のドラッグ（字のドラッグ）を始めず、押した所から字を選び直す。
// 選んだ字は写せる。ダブルクリックは語を、トリプルクリックは段落を選ぶ。HTML のページの枠の中は html.spec.ts が確かめる。
// 入力Form の中で選んだ字は除き、ブラウザのとおり HTML のドラッグを始める
import { testBook, testPage } from "../test/lineup"
import { SAMPLE_BOOKS } from "../test/sample-books"
import { expect, type Page, test } from "./fixtures"
import { afterFrames } from "./helpers/frames"
import { addBox, items } from "./helpers/paper"
import { selectText } from "./helpers/rich"
import { countDrags, dragSelect } from "./helpers/text-drag"
import { openFirstBook } from "./helpers/url"

const TEXT = "# 予定\n\n明日の会議を午後に移す話をしたい。\n\n[外へ](https://example.com/)\n"

test.use({
  books: [testBook("b1", "メモ", [testPage("@matomezu/markdown:markdown", "m1", { title: "1", text: TEXT })])],
})

const preview = (page: Page) => page.getByRole("region", { name: "プレビュー" })
const selected = (page: Page) => page.evaluate(() => String(document.getSelection()))

// プレビューの中の字 word の、頭と終わりの画面の位置
async function wordEnds(page: Page, word: string) {
  return preview(page).evaluate((pane, word) => {
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = (n as Text).data.indexOf(word)
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(n, at)
      range.setEnd(n, at + word.length)
      const r = range.getBoundingClientRect()
      return { from: { x: r.left + 1, y: r.top + r.height / 2 }, to: { x: r.right - 1, y: r.top + r.height / 2 } }
    }
    throw new Error(`no ${word}`)
  }, word)
}

test("プレビューで選んだ字を引いても、HTML のドラッグを始めず、押した所から字を選び直す", { tag: "@chromium" }, async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(preview(page)).toContainText("午後に移す")
  const { from, to } = await wordEnds(page, "会議を午後")
  await dragSelect(page, from, to)
  await expect.poll(() => selected(page)).toBe("会議を午後")
  const dragged = await countDrags(page)
  const again = await wordEnds(page, "議を午")
  await dragSelect(page, again.from, again.to)
  await afterFrames(page)
  expect(await dragged()).toBe(0)
  await expect.poll(() => selected(page)).toBe("議を午")
})

test("プレビューのリンクを引いても、HTML のドラッグを始めない", { tag: "@chromium" }, async ({ page }) => {
  await openFirstBook(page)
  const link = preview(page).getByRole("link", { name: "外へ" })
  await expect(link).toBeVisible()
  const box = (await link.boundingBox())!
  const dragged = await countDrags(page)
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await dragSelect(page, at, { x: at.x + 60, y: at.y + 60 })
  await afterFrames(page)
  expect(await dragged()).toBe(0)
})

test.describe("入力Form", () => {
  test.use({ books: [SAMPLE_BOOKS[0]!] })

  test("箱のブロックを書く入力Formで選んだ字を引くと、ブラウザのとおり HTML のドラッグを始める", {
    tag: "@chromium",
  }, async ({ page }) => {
    await openFirstBook(page)
    await addBox(page, 200, 150, "x")
    await items(page).locator("[data-block]").dblclick()
    const writer = page.getByLabel("ブロックを書く")
    await expect(writer).toBeFocused()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.type("会議を午後に移す")
    await selectText(writer, 0, 5)
    // 選んだ字の頭の上を押す
    const at = await writer.evaluate(() => {
      const r = document.getSelection()!.getRangeAt(0).getClientRects()[0]!
      return { x: r.left + 2, y: r.top + r.height / 2 }
    })
    const dragged = await countDrags(page)
    await dragSelect(page, at, { x: at.x + 80, y: at.y + 120 })
    await afterFrames(page)
    expect(await dragged()).toBeGreaterThan(0)
  })
})

test("プレビューのダブルクリックは語を、続けてもう一度押すと段落を選ぶ", async ({ page }) => {
  await openFirstBook(page)
  const { from } = await wordEnds(page, "午後")
  await page.mouse.click(from.x + 2, from.y, { clickCount: 3 })
  await expect.poll(() => selected(page)).toContain("明日の会議を午後に移す話をしたい。")
})
