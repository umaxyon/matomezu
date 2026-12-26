// マークダウンのページの鳥ツール: プレビューで字を選ぶと、選んだ字のそばに AI に伝えるスタンドが出る。伝言を付けると、原文の字の所（スパン）に付き（AI にはその字も見せる）、吹き出しはその字のそばに出る。
// 右の長押しで右プレスメニューを出せる（プレビューのミニマップも出す）。鳥ツールの間も、ペインの切り替えのボタンは押せる。
// 字に書いている間は、AI はそのページを変えられない（編集ロック。選んだ字が消えている間は変えられる）。付いた字は両方のペインで薄く塗り、ソースだけの並べ方では、その字に乗せている間と書く所がその字の中にある間だけ吹き出しを出す
import type { Page } from "@playwright/test"
import { testBook, testPage } from "../test/lineup"
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform, aiWrite } from "./helpers/ai"
import { TO_TEXT_END } from "./helpers/keys"
import { noteText, tellStand } from "./helpers/note"
import { picker, switchTool, toolNow } from "./helpers/tool-picker"
import { openFirstBook } from "./helpers/url"
import { wordEnds } from "./helpers/word-ends"

const TEXT = "# 予定\n\n明日の会議を午後に移す話をしたい。\n"

test.use({
  books: [testBook("b1", "メモ", [testPage("@matomezu/markdown:markdown", "m1", { title: "1", text: TEXT })])],
})

test("プレビューで字を選ぶと、その字のそばにスタンドが出る。伝言を付けると原文のその字の所に付き、吹き出しが出る", async ({
  page,
}) => {
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await expect(page.getByRole("region", { name: "プレビュー" })).toContainText("午後に移す")
  await switchTool(page, "@matomezu/base:bird")
  const { from, to } = await wordEnds(page.getByRole("region", { name: "プレビュー" }), "午後に移す")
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
      await aiPerform(
        page,
        { action: "@matomezu/base:page-update", args: { fields: { text: "消した" } }, on: { page: "m1" } },
        ai,
      )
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
  const { from, to } = await wordEnds(page.getByRole("region", { name: "プレビュー" }), "午後に移す")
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
  const word = await wordEnds(page.getByRole("region", { name: "ソース" }), "午後に移す")
  await page.mouse.move(word.from.x + 4, word.from.y)
  await expect(bubble).toBeVisible()
  await page.mouse.move(word.from.x, word.from.y + 200)
  await expect(bubble).toHaveCount(0)
  // 書く所がその字の中にある間も出る
  await page.mouse.click(word.from.x + 4, word.from.y)
  await page.mouse.move(word.from.x, word.from.y + 200)
  await expect(bubble).toBeVisible()
  await page.keyboard.press(TO_TEXT_END)
  await expect(bubble).toHaveCount(0)
})

test("右ボタンの長押しで右プレスメニューとプレビューのミニマップが出る。鳥を押すと鳥ツールになる", async ({ page }) => {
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

test("鳥ツールの間も、ペインの切り替えのボタンは押せる", async ({ page }) => {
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

// 並べた表示にして、プレビューの「午後に移す」に伝言を書きかけ、選択ツールでソースの原文を text に書き換える
async function rewriteWhileWriting(page: Page, text: string) {
  await openFirstBook(page)
  const preview = page.getByRole("region", { name: "プレビュー" })
  await expect(preview).toContainText("午後に移す")
  await page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "左右に並べる" }).click()
  await selectWord(page, "午後に移す")
  await noteText(tellStand(page)).fill("ここは午前に")
  await switchTool(page, "@matomezu/base:select")
  const source = page.getByRole("region", { name: "ソース" }).getByRole("textbox")
  await source.click()
  await source.fill(text)
  await expect(preview).not.toContainText("午後に移す")
  return source
}

// 鳥ツールで、プレビューの字 word を選ぶ
async function selectWord(page: Page, word: string) {
  await switchTool(page, "@matomezu/base:bird")
  const { from, to } = await wordEnds(page.getByRole("region", { name: "プレビュー" }), word)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await page.mouse.up()
  await expect(tellStand(page)).toBeVisible()
}

for (const [length, text] of [
  ["短い", "# 予定\n\n明日の話。\n"],
  ["長い", "# 予定\n\n明日の会議は中止にして、来週また日を決める。資料は共有フォルダに置く。\n"],
] as const)
  test(`書いている間に選んだ字が${length}字に替わると、スタンドは右上に理由を出し、AI はそのページを変えられる。選び直すと文が残り、送れる`, async ({
    page,
  }) => {
    const ai = await joinedAiAuth()
    const source = await rewriteWhileWriting(page, text)
    const stand = tellStand(page)
    await expect(stand.getByRole("status")).toHaveText("選んだ字が消えたか、変わりました鳥ツールで選び直してください")
    await expect(noteText(stand)).toHaveValue("ここは午前に")
    await expect(stand.getByRole("button", { name: "伝言", exact: true })).toBeDisabled()
    await expect(stand.getByRole("button", { name: "示す", exact: true })).toBeDisabled()
    await expect(source).toBeFocused()
    const box = (await stand.boundingBox())!
    const view = page.viewportSize()!
    expect(view.width - (box.x + box.width)).toBeLessThan(40)
    await expect.poll(() => page.evaluate(() => CSS.highlights.get("matomezu-span")?.size ?? 0)).toBe(0)

    // ソースを書き終えれば、AI はページを変えられる（スタンドは開いたまま）
    await source.blur()
    const change = { action: "@matomezu/base:page-update", args: { title: "AI の題" }, on: { page: "m1" } }
    await expect.poll(async () => (await aiWrite(page, change, ai)).ok).toBe(true)
    await expect(stand).toBeVisible()

    await selectWord(page, "明日の")
    await expect(noteText(stand)).toHaveValue("ここは午前に")
    await expect(stand.getByRole("status")).toHaveCount(0)
    await stand.getByRole("button", { name: "伝言", exact: true }).click()
    await expect(stand).toHaveCount(0)
    await expect(page.getByRole("button", { name: "伝言を開く" })).toHaveText("ここは午前に")
  })

test("選んだ字を消してから元に戻すと、スタンドは字のそばに戻り、書いているソースの焦点は残る", async ({ page }) => {
  await joinedAiAuth()
  const source = await rewriteWhileWriting(page, "# 予定\n")
  await expect(tellStand(page).getByRole("status")).toBeVisible()
  await source.fill(TEXT)
  await expect(tellStand(page).getByRole("status")).toHaveCount(0)
  await expect(tellStand(page).getByRole("button", { name: "伝言", exact: true })).toBeEnabled()
  await expect(source).toBeFocused()
})
