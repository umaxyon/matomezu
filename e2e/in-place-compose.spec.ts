// その場の編集で日本語を変換しているまま、ほかの物を押しても、変換中の字まで書いて終える
import { expect, type Locator, type Page, test } from "./fixtures"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { imeCompose } from "./helpers/ime"
import { newBook } from "./helpers/new-book"
import { items, onPaper, paper, settled } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

const composing = { tag: "@chromium" }

// 書いている入力Form input に「次の」と確定してから「ながれ」を変換中にする
async function composeIn(page: Page, input: Locator) {
  await expect(input).toBeFocused()
  await page.keyboard.insertText("次の")
  await imeCompose(page, "ながれ")
  await expect(input).toHaveText("次のながれ")
}

async function pressPaper(page: Page) {
  const at = await onPaper(page, 200, 450)
  await page.mouse.click(at.x, at.y)
}

test("見出し: 紙の上を押すと、変換中の字まで残る", composing, async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "見出し")
  const at = await onPaper(page, 200, 150)
  await page.mouse.click(at.x, at.y)
  const input = page.getByRole("textbox", { name: "見出し" })
  await composeIn(page, input)
  await pressPaper(page)
  await expect(input).toHaveCount(0)
  await expect(items(page)).toHaveText("次のながれ")
})

test(
  "箱: 紙の上を押すと、足したブロックにも書き直したブロックにも、変換中の字まで残る",
  composing,
  async ({ page }) => {
    await openFirstBook(page)
    await pickFooterMenuTool(page, "箱")
    const at = await onPaper(page, 200, 150)
    await page.mouse.click(at.x, at.y)
    const input = page.getByLabel("ブロックを書く")
    await composeIn(page, input)
    await pressPaper(page)
    await expect(input).toHaveCount(0)
    await expect(items(page)).toHaveText("次のながれ")

    await items(page).locator("[data-block]").dblclick()
    await expect(input).toBeFocused()
    await page.keyboard.press("ControlOrMeta+a")
    await composeIn(page, input)
    await pressPaper(page)
    await expect(input).toHaveCount(0)
    await expect(items(page)).toHaveText("次のながれ")
  },
)

test("星の段階評価: 紙の上を押すと、変換中の字まで残る", composing, async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "形")
  const panel = page.getByRole("toolbar", { name: "ツール" }).getByRole("group", { name: "形" })
  await panel.getByRole("button", { name: "星の段階評価" }).click()
  const at = await onPaper(page, 200, 150)
  await page.mouse.click(at.x, at.y)
  await expect(items(page)).toHaveCount(1)
  await page.keyboard.press("Enter")
  const input = page.getByRole("textbox", { name: "字" })
  await composeIn(page, input)
  await pressPaper(page)
  await expect(input).toHaveCount(0)
  await expect(items(page)).toContainText("次のながれ")
})

test("ツリーの節: ほかの節を押すと、変換中の字まで残り、押した節の字は変わらない", composing, async ({ page }) => {
  await openFirstBook(page)
  const add = await newBook(page, "木", "ツリー")
  await add.getByLabel("根のキャプション").fill("根")
  await add.getByRole("button", { name: "作成" }).click()
  await expect(paper(page)).toBeVisible()
  await paper(page).getByRole("button", { name: "子を足す" }).click()
  const input = paper(page).getByRole("textbox", { name: "キャプション" })
  await composeIn(page, input)
  const root = paper(page).locator('[data-root="true"]')
  await root.click()
  await expect(input).toHaveCount(0)
  await expect(paper(page).locator('[data-node]:not([data-root="true"])')).toHaveText("次のながれ")
  await expect(root).toHaveText("根")
})

test("ディレクトリ構成図の名前: ほかの行を押すと、変換中の字まで残る", composing, async ({ page }) => {
  await openFirstBook(page)
  const add = await newBook(page, "構成", "ディレクトリ構成図")
  await add.getByLabel("根のフォルダの名前").fill("proj")
  await add.getByRole("button", { name: "作成" }).click()
  const rows = paper(page).locator("[data-node]")
  await expect(rows).toHaveText(["proj"])
  await page.keyboard.press("f")
  const input = paper(page).getByRole("textbox", { name: "名前" })
  await composeIn(page, input)
  await rows.first().click()
  await expect(input).toHaveCount(0)
  await expect(rows).toHaveText(["proj", "次のながれ"])
})

test("シーケンス図の字: ライフラインを押すと、変換中の字まで残る", composing, async ({ page }) => {
  await openFirstBook(page)
  const add = await newBook(page, "やり取り", "シーケンス図")
  await add.getByLabel("ライフライン 1").fill("利用者")
  await add.getByLabel("ライフライン 2").fill("サーバー")
  await add.getByRole("button", { name: "作成" }).click()
  await expect(paper(page)).toBeVisible()
  await settled(page)
  await paper(page).locator("[data-step]").click()
  await page.keyboard.press("Enter")
  const input = paper(page).getByRole("textbox", { name: "字" })
  await composeIn(page, input)
  await paper(page).locator("[data-lifeline]").first().click()
  await expect(input).toHaveCount(0)
  await expect(paper(page).getByText("次のながれ")).toBeVisible()
  await expect(paper(page).getByText("利用者")).toBeVisible()
})

test(
  "範囲を選ばずに太字を押してから変換した字は、変換中にほかの節を押しても太字で残る",
  composing,
  async ({ page }) => {
    await openFirstBook(page)
    const add = await newBook(page, "木", "ツリー")
    await add.getByLabel("根のキャプション").fill("根")
    await add.getByRole("button", { name: "作成" }).click()
    await expect(paper(page)).toBeVisible()
    await paper(page).getByRole("button", { name: "子を足す" }).click()
    const input = paper(page).getByRole("textbox", { name: "キャプション" })
    await expect(input).toBeFocused()
    await page.keyboard.insertText("次の")
    await page.getByRole("toolbar", { name: "文字の装飾" }).getByRole("button", { name: "太字" }).click()
    await expect(input).toBeFocused()
    // 打ち進めてから文節を選び直した形（カーソルが、変換中の字の頭にある）
    await imeCompose(page, "なが")
    await imeCompose(page, "ながれ", 0)
    await expect(input).toHaveText("次のながれ")
    await paper(page).locator('[data-root="true"]').click()
    await expect(input).toHaveCount(0)
    const child = paper(page).locator('[data-node]:not([data-root="true"])')
    await expect(child).toHaveText("次のながれ")
    // 太字は、押したあとに書いた「ながれ」だけに付く
    await expect(child.getByText("ながれ", { exact: true })).toHaveCSS("font-weight", "700")
  },
)

test("太字を押してから範囲を選び直して変換すると、書いた字は太字にならない", composing, async ({ page }) => {
  await openFirstBook(page)
  const add = await newBook(page, "木", "ツリー")
  await add.getByLabel("根のキャプション").fill("根")
  await add.getByRole("button", { name: "作成" }).click()
  await expect(paper(page)).toBeVisible()
  await paper(page).getByRole("button", { name: "子を足す" }).click()
  const input = paper(page).getByRole("textbox", { name: "キャプション" })
  await expect(input).toBeFocused()
  await page.keyboard.insertText("あいうえ")
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft")
  await page.getByRole("toolbar", { name: "文字の装飾" }).getByRole("button", { name: "太字" }).click()
  await expect(input).toBeFocused()
  // 「いう」を選んで書き換える
  for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowRight")
  await imeCompose(page, "かきくけ")
  await expect(input).toHaveText("あかきくけえ")
  await paper(page).locator('[data-root="true"]').click()
  await expect(input).toHaveCount(0)
  const child = paper(page).locator('[data-node]:not([data-root="true"])')
  await expect(child).toHaveText("あかきくけえ")
  const bold = await child
    .locator("*")
    .evaluateAll(els => els.filter(e => getComputedStyle(e).fontWeight === "700").map(e => e.textContent))
  expect(bold).toEqual([])
})
