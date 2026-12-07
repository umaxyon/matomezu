// マークダウンのページの鳥の道具: プレビューで字を選ぶと、選んだ字のそばに AI に伝えるスタンドが出る。伝言を付けると、原文の字の所（スパン）に付き（AI にはその字も見せる）、吹き出しはその字のそばに出る。
// 右の長押しで右プレスメニューを出せる（プレビューのミニマップも出す）。鳥の道具の間も、ペインの切り替えのボタンは押せる。
// 字に書いている間は、AI はそのページを変えられない（編集ロック）。付いた字は両方のペインで薄く塗り、ソースだけの並べ方では、その字に乗せている間と書く所がその字の中にある間だけ吹き出しを出す
import { testBook, testPage } from "../test/lineup"
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { noteText, tellStand } from "./helpers/note"
import { picker, switchTool, toolNow } from "./helpers/tool-picker"
import { openFirstBook } from "./helpers/url"

const TEXT = "# 予定\n\n明日の会議を午後に移す話をしたい。\n"

test.use({
  books: [testBook("b1", "メモ", [testPage("@matomezu/markdown:markdown", "m1", { title: "1", text: TEXT })])],
})

// ペイン pane（プレビューかソース）の中の字 word の、頭と終わりの画面の位置
async function wordEnds(page: Page, word: string, pane = "プレビュー") {
  return page.getByRole("region", { name: pane }).evaluate((pane, word) => {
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

test("プレビューで字を選ぶと、その字のそばにスタンドが出る。伝言を付けると原文のその字の所に付き、吹き出しが出る", async ({
  page,
}) => {
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await expect(page.getByRole("region", { name: "プレビュー" })).toContainText("午後に移す")
  await switchTool(page, "@matomezu/base:bird")
  const { from, to } = await wordEnds(page, "午後に移す")
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await page.mouse.up()
  await expect(tellStand(page)).toBeVisible()
  // スタンドは選んだ字の近く（下）に立つ
  const stand = (await tellStand(page).boundingBox())!
  expect(Math.abs(stand.y - to.y)).toBeLessThan(80)
  // 字に書いている間は、AI はそのページの原文を変えられない
  const update = async () =>
    (
      await (
        await page.request.post("/api/ai/perform", {
          headers: ai,
          data: { action: "@matomezu/base:page-update", args: { fields: { text: "消した" } }, on: { page: "m1" } },
        })
      ).json()
    ).reason as string | undefined
  await expect.poll(update).toBe("being-edited")
  await noteText(tellStand(page)).fill("ここは午前に")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "伝言を開く" })).toBeVisible()

  const read = (await (await page.request.get("/api/ai/pages/m1", { headers: ai })).json()) as {
    annotations: { anchors: unknown[] }[]
  }
  const [span] = (read.annotations[0]?.anchors ?? []) as { field: string; start: number; end: number; quote: string }[]
  expect(span?.field).toBe("text")
  expect(TEXT.slice(span?.start, span?.end)).toBe("午後に移す")
  // AI には、位置と一緒にその字を見せる
  expect(span?.quote).toBe("午後に移す")
})

test("付いた字は薄く塗る。ソースだけの並べ方では、付いた字に乗せている間と、書く所がその字の中にある間だけ吹き出しが出る", async ({
  page,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  await expect(page.getByRole("region", { name: "プレビュー" })).toContainText("午後に移す")
  await switchTool(page, "@matomezu/base:bird")
  const { from, to } = await wordEnds(page, "午後に移す")
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await page.mouse.up()
  await noteText(tellStand(page)).fill("ここは午前に")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toBeVisible()
  await expect.poll(() => page.evaluate(() => CSS.highlights.get("matomezu-span")?.size ?? 0)).toBe(1)

  await switchTool(page, "@matomezu/base:select")
  await page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "ソース", exact: true }).click()
  await expect(page.getByRole("region", { name: "プレビュー" })).toHaveCount(0)
  await expect(bubble).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => CSS.highlights.get("matomezu-span")?.size ?? 0)).toBe(1)
  const word = await wordEnds(page, "午後に移す", "ソース")
  await page.mouse.move(word.from.x + 4, word.from.y)
  await expect(bubble).toBeVisible()
  await page.mouse.move(word.from.x, word.from.y + 200)
  await expect(bubble).toHaveCount(0)
  // 書く所がその字の中にある間も出る
  await page.mouse.click(word.from.x + 4, word.from.y)
  await page.mouse.move(word.from.x, word.from.y + 200)
  await expect(bubble).toBeVisible()
  await page.keyboard.press("ControlOrMeta+End")
  await expect(bubble).toHaveCount(0)
})

test("右ボタンの長押しで右プレスメニューとプレビューのミニマップが出る。鳥を押すと鳥の道具になる", async ({ page }) => {
  await joinedAiAuth()
  await openFirstBook(page)
  const preview = page.getByRole("region", { name: "プレビュー" })
  await expect(preview).toContainText("午後に移す")
  const box = (await preview.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 60)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(page.locator("[data-minimap=picker]")).toBeVisible()
  await expect(async () => {
    await picker(page).getByRole("button", { name: "鳥ツール" }).click({ timeout: 1000 })
    expect(await toolNow(page)).toBe("@matomezu/base:bird")
  }).toPass()
})

test("鳥の道具の間も、ペインの切り替えのボタンは押せる", async ({ page }) => {
  await joinedAiAuth()
  await openFirstBook(page)
  await expect(page.getByRole("region", { name: "プレビュー" })).toContainText("午後に移す")
  await switchTool(page, "@matomezu/base:bird")
  const panes = page.getByRole("toolbar", { name: "ペイン" })
  await panes.getByRole("button").first().click()
  await expect(page.getByRole("region", { name: "プレビュー" })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "ソース" })).toBeVisible()
  expect(await toolNow(page)).toBe("@matomezu/base:bird")
})
