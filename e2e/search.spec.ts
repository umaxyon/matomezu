// 検索（base の検索ダイアログ。探せるのはマークダウン・図面などのページ）: Mod+F で開き、打つと当たりを数えて光らせ、次・前へ移り、置き換え、閉じると今の当たりを選ぶ。
// ブック全体の検索は、当たりのある次のページを開いて移る。ダイアログは見出しを掴んで動かせる
import { expect, type Page, test } from "./fixtures"
import { afterFrames } from "./helpers/frames"
import { TO_TEXT_START } from "./helpers/keys"
import { addFromTabs, newMarkdownBook } from "./helpers/new-book"
import { addBox, drawLine, items, onPaper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

// ブックスクリーンでマークダウンのページを作り、ページの原文を text にする
async function markdownBook(page: Page, text: string) {
  await newMarkdownBook(page)
  // 並べ方を選んでおく（選ばないと、本文のあるページに替えたときプレビューだけで開く）
  await page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "左右に並べる" }).click()
  await page.getByRole("region", { name: "ソース" }).getByRole("textbox").click()
  await page.keyboard.insertText(text)
  await expect(page.getByRole("region", { name: "プレビュー" })).toContainText(text.split("\n")[0]!.replace(/^# /, ""))
}

const dialog = (page: Page) => page.getByRole("dialog", { name: "検索ダイアログ" })
const lit = (page: Page, name: string) => page.evaluate(n => CSS.highlights.get(n)?.size ?? 0, name)

const count = (page: Page) => dialog(page).locator("[data-search-count]")
const source = (page: Page) => page.getByRole("region", { name: "ソース" }).getByRole("textbox")

test("Mod+F で開き、打つと当たりを数えて両方のペインで光らせ、Enter・Shift+Enter で次・前へ移り、Esc で閉じると今の当たりを選んで書ける", async ({
  page,
}) => {
  await markdownBook(page, "# 猫の話\n\n猫が好き。**猫**は丸い。\n\n犬より猫。")
  await page.keyboard.press("ControlOrMeta+f")
  await expect(dialog(page)).toBeVisible()
  // 1 字ずつ打っても、打った字は残る（打つたびに焦点を当て直して選ばない）
  await page.keyboard.type("猫が")
  await expect(dialog(page).getByLabel("探す")).toHaveValue("猫が")
  await expect(count(page)).toHaveText("1/1")
  // 字を変えても、今の当たりは今の所の頭から選び直す（「猫が」の当たりの「猫」のまま）
  await page.keyboard.press("Backspace")
  await expect(count(page)).toHaveText("2/4")
  await page.keyboard.press("Shift+Enter")
  await expect(count(page)).toHaveText("1/4")
  // 当たり 4 つを、ソース（4）とプレビュー（4）で光らせる。今の当たりは両方で 1 つずつ
  await expect.poll(() => lit(page, "matomezu-search")).toBe(8)
  await expect.poll(() => lit(page, "matomezu-search-current")).toBe(2)
  await page.keyboard.press("Enter")
  await expect(count(page)).toHaveText("2/4")
  await page.keyboard.press("Shift+Enter")
  await page.keyboard.press("Shift+Enter")
  await expect(count(page)).toHaveText("4/4")
  await page.keyboard.press("Escape")
  await expect(dialog(page)).toHaveCount(0)
  await expect.poll(() => lit(page, "matomezu-search")).toBe(0)
  // 今の当たり（最後の「猫」）を選んでいるので、打つと置き換わる
  await page.keyboard.type("犬")
  await expect(source(page)).toHaveValue("# 猫の話\n\n猫が好き。**猫**は丸い。\n\n犬より犬。")
})

test("原文の上の方に書き足して後ろのブロックの位置がずれても、プレビューの光りは今の当たりの字に当たる", async ({
  page,
}) => {
  await markdownBook(page, "犬\n\nねこ猫ねこ")
  await page.keyboard.press("ControlOrMeta+f")
  await page.keyboard.type("猫")
  await expect(count(page)).toHaveText("1/1")
  await expect.poll(() => lit(page, "matomezu-search")).toBe(2)
  await source(page).click()
  await page.keyboard.press(TO_TEXT_START)
  await page.keyboard.insertText("あいう\n\n")
  await expect(source(page)).toHaveValue("あいう\n\n犬\n\nねこ猫ねこ")
  const previewHits = () =>
    page.evaluate(() =>
      [...(CSS.highlights.get("matomezu-search") ?? [])]
        .filter(r => (r as Range).startContainer.parentElement?.closest("[data-markdown-document]"))
        .map(r => r.toString()),
    )
  await expect.poll(previewHits).toEqual(["猫"])
})

test("長い文でも、前の行を直したあとに、ソースのその字だけを光らせる", async ({ page }) => {
  await markdownBook(
    page,
    Array.from({ length: 260 }, (_, i) => (i % 120 === 110 ? `行 ${i} の猫です` : `行 ${i}`)).join("\n"),
  )
  await page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "ソース", exact: true }).click()
  const hits = () =>
    page.evaluate(() =>
      [...(CSS.highlights.get("matomezu-search") ?? [])].map(r => {
        const range = r as Range
        const line = range.startContainer.parentElement?.closest("[data-line]")
        return `${range} / ${line?.textContent}`
      }),
    )
  await page.keyboard.press("ControlOrMeta+f")
  await page.keyboard.type("猫")
  await expect.poll(hits).toEqual(["猫 / 行 110 の猫です", "猫 / 行 230 の猫です"])
  // 検索ダイアログを開いたまま、先頭に 1 行と、途中の行に字を足す
  await source(page).press(TO_TEXT_START)
  await page.keyboard.type("猫の行\n")
  await expect(source(page)).toHaveValue(/^猫の行\n行 0\n/)
  await expect.poll(hits).toEqual(["猫 / 猫の行", "猫 / 行 110 の猫です", "猫 / 行 230 の猫です"])
})

test("プレビューでは、文中のコードの中とエスケープの当たりも、その字だけを光らせる", async ({ page }) => {
  await markdownBook(page, "# 題\n\n犬 `let 猫 = 1` と \\*猫")
  await page.keyboard.press("ControlOrMeta+f")
  await page.keyboard.type("猫")
  await expect(count(page)).toHaveText("1/2")
  const previewHits = () =>
    page.evaluate(() =>
      [...(CSS.highlights.get("matomezu-search") ?? [])]
        .filter(r => (r as Range).startContainer.parentElement?.closest("[data-markdown-document]"))
        .map(r => r.toString()),
    )
  await expect.poll(previewHits).toEqual(["猫", "猫"])
  await page.keyboard.press("Escape")
  await page.keyboard.press("ControlOrMeta+f")
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("\\*")
  await expect.poll(previewHits).toEqual(["*"])
})

test("Mod+Alt+F は置換の入力Formから始め、1 つ置換は今の当たりだけ、全部置換は全部を替える。正規表現が読めないと 0/0", async ({
  page,
}) => {
  await markdownBook(page, "cat cat cat")
  await page.keyboard.press("ControlOrMeta+Alt+f")
  await expect(dialog(page).getByLabel("置換")).toBeFocused()
  // 置換の入力Formで 1 字ずつ打っても、焦点は置換の入力Formのまま
  await page.keyboard.type("dog")
  await expect(dialog(page).getByLabel("置換")).toBeFocused()
  await expect(dialog(page).getByLabel("置換")).toHaveValue("dog")
  await dialog(page).getByLabel("探す").fill("cat")
  await expect(count(page)).toHaveText("1/3")
  await dialog(page).getByRole("button", { name: "1 つ置換" }).click()
  await expect(source(page)).toHaveValue("dog cat cat")
  await expect(count(page)).toHaveText("1/2")
  await dialog(page).getByRole("button", { name: "全部置換" }).click()
  await expect(source(page)).toHaveValue("dog dog dog")
  await dialog(page).getByLabel("正規表現").check()
  await dialog(page).getByLabel("探す").fill("(")
  await expect(count(page)).toHaveText("0/0")
  await expect(dialog(page).getByLabel("探す")).toHaveAttribute("aria-invalid", "true")
})

test("ブック全体では、当たりのある次のページを開いて移る。見出しを掴んで動かした所は、閉じて開き直しても同じ", async ({
  page,
}) => {
  await markdownBook(page, "一枚目に 猫")
  await addFromTabs(page, "マークダウン")
  await page
    .getByRole("dialog", { name: /^新しい/ })
    .getByRole("button", { name: "作成" })
    .click()
  await source(page).click()
  await page.keyboard.insertText("二枚目にも 猫")
  await page.getByRole("tab", { name: "ページ 1" }).click()
  await expect(source(page)).toHaveValue("一枚目に 猫")
  await page.keyboard.press("ControlOrMeta+Shift+f")
  await page.keyboard.insertText("猫")
  await expect(count(page)).toHaveText("1/2（1 / 2）")
  await page.keyboard.press("Enter")
  await expect(count(page)).toHaveText("2/2（2 / 2）")
  await expect(source(page)).toHaveValue("二枚目にも 猫")
  // 見出しを掴んで動かす
  const head = dialog(page).getByText("検索", { exact: true })
  const at = (await head.boundingBox())!
  await page.mouse.move(at.x + 5, at.y + 5)
  await page.mouse.down()
  await page.mouse.move(at.x - 300, at.y + 200, { steps: 5 })
  await page.mouse.up()
  const moved = (await dialog(page).boundingBox())!
  await page.keyboard.press("Escape")
  await expect(dialog(page)).toBeHidden()
  await page.keyboard.press("ControlOrMeta+f")
  const again = (await dialog(page).boundingBox())!
  expect([Math.round(again.x), Math.round(again.y)]).toEqual([Math.round(moved.x), Math.round(moved.y)])
})

test("図面では当たりのある形を光らせ（今の当たりは濃く）、次へ移ると光りも移り、閉じると今の当たりの形を選ぶ。全部置換は形の字を替える", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 100, 150, "猫")
  await addBox(page, 400, 150, "犬")
  await addBox(page, 100, 400, "猫と猫")
  await expect(items(page)).toHaveCount(3)
  const [first, second, third] = [items(page).nth(0), items(page).nth(1), items(page).nth(2)]
  await page.keyboard.press("Escape")
  await page.keyboard.press("ControlOrMeta+f")
  await dialog(page).getByLabel("探す").fill("猫")
  await expect(count(page)).toHaveText("1/3")
  await expect(first).toHaveAttribute("data-search", "current")
  await expect(second).toHaveAttribute("data-search", "none")
  await expect(third).toHaveAttribute("data-search", "hit")
  // 置いたまま選んでいる箱も、開いている間は選びの枠を出さない
  await expect(third).toHaveAttribute("data-selected", "false")
  await page.keyboard.press("Enter")
  await expect(count(page)).toHaveText("2/3")
  await expect(first).toHaveAttribute("data-search", "hit")
  await expect(third).toHaveAttribute("data-search", "current")
  await page.keyboard.press("Escape")
  await expect(dialog(page)).toBeHidden()
  await expect(third).toHaveAttribute("data-selected", "true")
  await expect(first).toHaveAttribute("data-search", "none")
  await page.keyboard.press("ControlOrMeta+Alt+f")
  await dialog(page).getByLabel("置換").fill("狐")
  await dialog(page).getByLabel("探す").fill("猫")
  await expect(count(page)).toHaveText(/\/3$/)
  await dialog(page).getByRole("button", { name: "全部置換" }).click()
  await expect(count(page)).toHaveText("0/0")
  await expect(first).toContainText("狐")
  await expect(third).toContainText("狐と狐")
  await expect(second).toContainText("犬")
})

test("図面では線のキャプションの当たりに枠を付け、閉じると今の当たりの線を選ぶ", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 150, 150, "始")
  await addBox(page, 550, 150, "終")
  // 空いた所は、窓の下の行から離す（紙の y 650 は窓の下の端に近く、数 px のずれで下の行に当たり、選択が外れない）
  const empty = await onPaper(page, 900, 500)
  await page.mouse.click(empty.x, empty.y)
  await drawLine(page, "始", "終")
  const line = page.locator("[data-item]:not([data-shape])")
  await line.locator("polyline").last().dispatchEvent("dblclick")
  const edit = page.getByRole("dialog", { name: "線の編集" })
  await edit.getByLabel("キャプション", { exact: true }).fill("猫の線")
  await edit.getByRole("button", { name: "確定" }).click()
  await page.mouse.click(empty.x, empty.y)
  await expect(line).not.toHaveAttribute("data-selected", "true")
  await page.keyboard.press("ControlOrMeta+f")
  await dialog(page).getByLabel("探す").fill("猫")
  await expect(count(page)).toHaveText("1/1")
  await expect(line.locator("[data-search]")).toHaveAttribute("data-search", "current")
  await page.keyboard.press("Escape")
  await expect(dialog(page)).toBeHidden()
  await expect(line).toHaveAttribute("data-selected", "true")
})

// 大きさを測るために検索ダイアログを開き、中の字のフォントが読めるまで待つ（読めるまでは代わりのフォントで描かれ、高さが 1px 違う）
async function openToMeasure(page: Page) {
  await page.keyboard.press("ControlOrMeta+f")
  await expect(dialog(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

// 検索ダイアログの見出しをつかんで、窓の (x, y) まで動かす（離さない）
async function dragHead(page: Page, x: number, y: number) {
  const at = (await dialog(page).getByText("検索", { exact: true }).boundingBox())!
  await page.mouse.move(at.x + 5, at.y + 5)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps: 5 })
}

test("検索ダイアログを動かしている間に Escape を押すと、閉じずに元の所へ戻る。離してからもう一度押すと閉じる", async ({
  page,
}) => {
  await markdownBook(page, "猫")
  await openToMeasure(page)
  const first = (await dialog(page).boundingBox())!
  await dragHead(page, 300, 300)
  await expect.poll(async () => (await dialog(page).boundingBox())!.x).toBeLessThan(first.x - 50)
  await page.keyboard.press("Escape")
  await expect.poll(() => dialog(page).boundingBox()).toEqual(first)
  await page.mouse.move(320, 320, { steps: 3 })
  await page.mouse.up()
  await afterFrames(page)
  expect(await dialog(page).boundingBox()).toEqual(first)
  // 動かしたあとの取り消しは、前に動かした所へ戻る
  await dragHead(page, 300, 300)
  await page.mouse.up()
  const moved = (await dialog(page).boundingBox())!
  await dragHead(page, 500, 200)
  await page.keyboard.press("Escape")
  await expect.poll(() => dialog(page).boundingBox()).toEqual(moved)
  await page.mouse.up()
  await page.keyboard.press("Escape")
  await expect(dialog(page)).toBeHidden()
})

test("右下へ寄せた検索ダイアログは、窓を縮めても見出しをつかめる所に残り、窓を戻すと元の所へ戻る", async ({ page }) => {
  await markdownBook(page, "猫")
  await openToMeasure(page)
  const view = page.viewportSize()!
  await dragHead(page, view.width - 5, view.height - 5)
  await page.mouse.up()
  const moved = (await dialog(page).boundingBox())!
  await page.setViewportSize({ width: view.width - 300, height: view.height - 200 })
  await expect(dialog(page).getByText("検索", { exact: true })).toBeInViewport({ ratio: 1 })
  await dragHead(page, 200, 200)
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await page.setViewportSize(view)
  await expect.poll(() => dialog(page).boundingBox()).toEqual(moved)
})
