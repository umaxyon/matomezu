// マークダウンのページ（@matomezu/markdown）: 紙を置かず、ソースとプレビューのペインを（選んでいなければ空のページは左右、本文のあるページはプレビューだけで）開く。上の行のボタンで並べ方を変え、見出しのドラッグで入れ替え、境目のドラッグで大きさを変え（どれも読み直しても戻る）、右クリックでページの設定を開く

import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiWrite } from "./helpers/ai"
import { pageIn } from "./helpers/books"
import { TO_TEXT_START } from "./helpers/keys"
import { addPage, newMarkdownBook } from "./helpers/new-book"
import { backToBook, openGeneral, openSettings, settingsDialog } from "./helpers/settings"
import { pickFromMenu } from "./helpers/stage-menu"
import { picker } from "./helpers/tool-picker"
import { openFirstBook, urlStages } from "./helpers/url"

const pane = (page: Page, name: string) => page.getByRole("region", { name })

test("紙を置かずに、ソースとプレビューを左右に並べて開く。上の行のボタンで、ソースだけ・プレビューだけ・上下に並べるに変える（押したボタンは押した見た目）", async ({
  page,
}) => {
  await newMarkdownBook(page)
  const stage = page.locator("[data-stage]").first()
  await expect(stage).toHaveAttribute("data-paper", "false")
  await expect(pane(page, "ソース")).toBeVisible()
  await expect(pane(page, "プレビュー")).toBeVisible()
  const source = (await pane(page, "ソース").boundingBox())!
  const preview = (await pane(page, "プレビュー").boundingBox())!
  expect(preview.x).toBeGreaterThan(source.x) // 左右
  // 紙（A4）より狭いペインでは、紙の幅のまま縮めて収める（横にはみ出さない）
  const article = (await pane(page, "プレビュー").locator("article").boundingBox())!
  expect(article.width).toBeLessThanOrEqual(preview.width)
  const button = (name: string) =>
    page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name, exact: true })
  await expect(button("左右に並べる")).toHaveAttribute("aria-pressed", "true")

  await button("プレビュー").click()
  await expect(pane(page, "ソース")).toHaveCount(0)
  await expect(pane(page, "プレビュー")).toBeVisible()
  await expect(button("プレビュー")).toHaveAttribute("aria-pressed", "true")
  await expect(button("左右に並べる")).toHaveAttribute("aria-pressed", "false")
  await button("ソース").click()
  await expect(pane(page, "ソース")).toBeVisible()
  await expect(pane(page, "プレビュー")).toHaveCount(0)

  await button("上下に並べる").click()
  const top = (await pane(page, "プレビュー").boundingBox())!
  const bottom = (await pane(page, "ソース").boundingBox())!
  expect(bottom.y).toBeGreaterThan(top.y) // 上下は、入れ替えていなければプレビューが上
  await button("左右に並べる").click()
  expect((await pane(page, "ソース").boundingBox())!.x).toBeLessThan((await pane(page, "プレビュー").boundingBox())!.x) // 左右に戻せばソースが左
})

test("並べ方のボタンは、画面を分割しても上の行の左端に並ぶ", async ({ page }) => {
  await newMarkdownBook(page)
  await pickFromMenu(page, "画面を分割")
  const stage = page.locator("[data-stage]").first()
  const bar = (await stage.getByRole("toolbar", { name: "ペイン" }).boundingBox())!
  const left = (await stage.boundingBox())!.x
  expect(bar.x - left).toBeLessThan(20)
})

// 見出し（ペインの名前）の真ん中から、to のペインの真ん中までドラッグして離す
async function dragHeading(page: Page, from: string, to: { x: number; y: number }) {
  const tab = (await pane(page, from).getByText(from, { exact: true }).first().boundingBox())!
  await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
}
const middle = (box: { x: number; y: number; width: number; height: number }) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
})

test("見出しを掴んでもう片方のペインの上で離すと入れ替わり、ほかの所で離すと戻る。入れ替えてもソースに書き続けられる", async ({
  page,
}) => {
  await newMarkdownBook(page)
  const box = async (name: string) => (await pane(page, name).boundingBox())!
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.type("書き")
  // 上の行（ペインの外）で離すと、入れ替えない
  const bar = (await page.getByRole("toolbar", { name: "ペイン" }).boundingBox())!
  await dragHeading(page, "ソース", { x: bar.x + bar.width + 200, y: middle(bar).y })
  expect((await box("ソース")).x).toBeLessThan((await box("プレビュー")).x)
  // もう片方のペインの上で離すと入れ替わる
  await dragHeading(page, "ソース", middle(await box("プレビュー")))
  expect((await box("ソース")).x).toBeGreaterThan((await box("プレビュー")).x)
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.press("End")
  await page.keyboard.type("足す")
  await expect(pane(page, "ソース").getByRole("textbox")).toHaveValue("書き足す")
  // 上下に並べても、入れ替えた順のまま（プレビューが上）
  await page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "上下に並べる" }).click()
  expect((await box("ソース")).y).toBeGreaterThan((await box("プレビュー")).y)
})

test("境目を掴んで動かすとペインの大きさが変わり、ダブルクリックで半分に戻る。並べ方・入れ替えた順・境目は読み直しても戻る", async ({
  page,
}) => {
  await newMarkdownBook(page)
  const box = async (name: string) => (await pane(page, name).boundingBox())!
  const splitter = page.locator("[data-pane-splitter]")
  const panes = { x: (await box("ソース")).x, w: (await box("ソース")).width + (await box("プレビュー")).width }
  const at = middle((await splitter.boundingBox())!)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(panes.x + panes.w * 0.3, at.y, { steps: 5 })
  await page.mouse.up()
  expect((await box("ソース")).width / panes.w).toBeCloseTo(0.3, 1)
  await splitter.dblclick()
  expect((await box("ソース")).width / panes.w).toBeCloseTo(0.5, 1)

  // 上下に並べ、入れ替えて、上のペインを 3 割にしてから読み直す
  await page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "上下に並べる" }).click()
  await dragHeading(page, "ソース", middle(await box("プレビュー")))
  const column = { y: (await box("ソース")).y, h: (await box("ソース")).height + (await box("プレビュー")).height }
  const mid = middle((await splitter.boundingBox())!)
  await page.mouse.move(mid.x, mid.y)
  await page.mouse.down()
  await page.mouse.move(mid.x, column.y + column.h * 0.3, { steps: 5 })
  await page.mouse.up()
  // 上下に並べた時点で画面の場所に並べ方が入るので、入れ替えと境目まで書かれるのを待つ（境目はしばらく待ってまとめて書く）
  const layout = () => urlStages(page)[0]?.s?.["@matomezu/markdown:pane-layout"] as { first?: string; share?: number }
  await expect.poll(() => layout()?.first).toBe("source")
  await expect.poll(() => layout()?.share ?? 0).toBeLessThan(0.4)
  await page.reload()
  await expect(
    page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "上下に並べる" }),
  ).toHaveAttribute("aria-pressed", "true")
  const [top, bottom] = [await box("ソース"), await box("プレビュー")] // 上下の既定（プレビューが上）を入れ替えた
  expect(bottom.y).toBeGreaterThan(top.y)
  expect(top.height / (top.height + bottom.height)).toBeCloseTo(0.3, 1)
})

test("並べ方を選んでいないとき、空のページは左右で開き、書いても左右のまま。本文のあるページは開き直すとプレビューだけで開く。選んだ並べ方は本文があっても優先する", async ({
  page,
}) => {
  await newMarkdownBook(page)
  const button = (name: string) =>
    page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name, exact: true })
  await expect(button("左右に並べる")).toHaveAttribute("aria-pressed", "true")
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.type("# 見出し")
  await expect(pane(page, "プレビュー").getByRole("heading", { name: "見出し" })).toBeVisible()
  await expect(pane(page, "ソース")).toBeVisible() // 書いても並べ方は変わらない
  expect(urlStages(page)[0]?.s).toBeUndefined() // 開いたときに決めた並べ方は場所に入れない
  await page.reload()
  await expect(pane(page, "ソース")).toHaveCount(0)
  await expect(button("プレビュー")).toHaveAttribute("aria-pressed", "true")
  await button("左右に並べる").click()
  await expect.poll(() => urlStages(page)[0]?.s).toBeTruthy()
  await page.reload()
  await expect(pane(page, "ソース")).toBeVisible()
  await expect(button("左右に並べる")).toHaveAttribute("aria-pressed", "true")
})

test("言語名の付いたコードの塊と生の HTML は、キーワード・文字列などを字と違う色で描く。言語名の無い塊は色付けしない", async ({
  page,
}) => {
  await newMarkdownBook(page)
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.insertText('```ts\nconst a = "s"\n```\n\n```\nconst b = 1\n```\n\n<div class="x">h</div>')
  const preview = pane(page, "プレビュー")
  const code = preview.locator("pre").first()
  await expect(code.locator('[data-code-color="keyword"]')).toHaveText("const")
  const color = (el: ReturnType<typeof code.locator>) => el.evaluate(e => getComputedStyle(e).color)
  const [keyword, string, text] = [
    await color(code.locator('[data-code-color="keyword"]')),
    await color(code.locator('[data-code-color="string"]')),
    await color(code),
  ]
  expect(new Set([keyword, string, text]).size).toBe(3)
  await expect(preview.locator("pre").nth(1).locator("[data-code-color]")).toHaveCount(0)
  await expect(preview.locator("pre").nth(2).locator('[data-code-color="tag"]').first()).toBeVisible()
})

test("プレビューのペインの右クリックで、設定を開いてページの名前を変えられる", async ({ page }) => {
  await newMarkdownBook(page)
  await pane(page, "プレビュー").click({ button: "right", position: { x: 60, y: 120 } })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "基本設定" })
  await dialog.getByLabel("名前", { exact: true }).fill("1 章")
  await dialog.getByRole("button", { name: "閉じる" }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole("tab", { name: "1 章" })).toBeVisible()
})

test("プレビューのペインの右クリックのメニューで、上の行のボタンと同じ 4 つの並べ方を選べる", async ({ page }) => {
  await newMarkdownBook(page)
  const menu = page.getByRole("menu")
  await pane(page, "プレビュー").click({ button: "right", position: { x: 60, y: 120 } })
  await expect(menu.getByRole("menuitem")).toContainText(["ソース", "左右に並べる", "上下に並べる", "プレビュー"])
  await menu.getByRole("menuitem", { name: "プレビュー", exact: true }).click()
  await expect(pane(page, "ソース")).toHaveCount(0)
  await pane(page, "プレビュー").click({ button: "right", position: { x: 60, y: 120 } })
  await menu.getByRole("menuitem", { name: "上下に並べる" }).click()
  const top = (await pane(page, "プレビュー").boundingBox())!
  expect((await pane(page, "ソース").boundingBox())!.y).toBeGreaterThan(top.y)
})

test("ソースのペインに書くと描いた文書が変わる（読むのは Web Worker）。Tab キーは Tab 文字を書き、続けて書いた物を Mod+Z で元に戻し、Mod+Shift+Z でやり直す", async ({
  page,
}) => {
  await page.clock.install()
  await newMarkdownBook(page)
  const field = () => pane(page, "ソース").getByRole("textbox")
  await field().click()
  // 続けて書いた物は書く間の長さで画面の履歴の段が切れるので、時計を止めて書く（流れたままだと、負荷の重い間に段が分かれる）
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000)
  await page.keyboard.type("# 見出し")
  await expect(pane(page, "プレビュー").getByRole("heading", { name: "見出し" })).toBeVisible()
  // 書いたあとの原文は、画面とは別の処理の流れ（Web Worker）で読む
  expect(page.workers().map(w => new URL(w.url()).pathname)).toContain("/markdown-parse-worker.js")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Tab")
  await page.keyboard.type("本文")
  await expect(field()).toHaveValue("# 見出し\n\t本文")
  await page.keyboard.press("ControlOrMeta+z")
  // 元に戻すは、送った書き込みの答えが全部来てから行う（書き込みは 1 字ごとに答えを待って 1 つずつ送る）。戻るのを長めに待つ
  await expect(field()).toHaveValue("", { timeout: 20_000 })
  await page.keyboard.press("ControlOrMeta+Shift+z")
  await expect(field()).toHaveValue("# 見出し\n\t本文")
})

test("ソースのエディタは既定で行番号を出し、設定画面の「マークダウン」でカーソルのある行の下線と空白の印を入れられる（印は字を足さず、テキストFormの字の並びとずれない）", async ({
  page,
}) => {
  await openFirstBook(page)
  await openGeneral(page)
  await settingsDialog(page).getByRole("tab", { name: "マークダウン" }).click()
  const markdown = settingsDialog(page).getByRole("tabpanel", { name: "マークダウン" })
  await expect(markdown.getByRole("switch", { name: "行番号を出す" })).toBeChecked()
  await markdown.getByRole("switch", { name: "カーソル行に下線" }).click()
  await expect(markdown.getByRole("switch", { name: "空白と Tab を見せる" })).toBeChecked()
  await page.keyboard.press("Escape")
  await newMarkdownBook(page)
  const source = pane(page, "ソース")
  const field = source.getByRole("textbox")
  await field.click()
  const long = "長い行".repeat(40)
  await page.keyboard.type("# 見出し\n- 項目 　末尾\n\tcode\n")
  // 長い行は 1 字ずつ打つと、字ごとに描き直すので込んだ機械で時間切れになる。まとめて入れる
  await page.keyboard.insertText(long)
  await expect(source.locator("[data-line-numbers='true']")).toHaveCount(1)
  await expect(source.locator("[data-line]")).toHaveCount(4)
  // 下線のある行が、上から何行目か
  const currentLine = () =>
    source.locator("[data-line]").evaluateAll(lines => lines.findIndex(l => l.hasAttribute("data-current")) + 1)
  // 書く所は 4 行目（折り返した長い行）
  await expect.poll(currentLine).toBe(4)
  await page.keyboard.press(TO_TEXT_START)
  await expect.poll(currentLine).toBe(1)
  await expect(source.locator("[data-blank='space']")).toHaveCount(3) // 「# 」「- 」「項目 」
  await expect(source.locator("[data-blank='wide']")).toHaveCount(1)
  await expect(source.locator("[data-blank='tab']")).toHaveCount(1)
  await expect(field).toHaveValue(`# 見出し\n- 項目 　末尾\n\tcode\n${long}`)
  // 写しとテキストFormの字の並びが同じなら、テキストFormの中身は写しの高さに収まる（はみ出さない）
  const overflow = await field.evaluate(el => el.scrollHeight - el.clientHeight)
  expect(overflow).toBeLessThanOrEqual(1)
  await source.screenshot({ path: "e2e/.results/markdown-source-look.png" })
})

test("描いた文書は、段落の中の改行 1 つを既定で改行にし、設定画面の「マークダウン」で空白（GFM のとおり）に変えられる", async ({
  page,
}) => {
  await newMarkdownBook(page)
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.type("一行目\n二行目")
  const paragraph = pane(page, "プレビュー").locator("p")
  await expect(paragraph).toContainText("二行目")
  // 段落が何行に描かれているか（字の四角の上端が何通りあるか。ペインを縮めて描いても変わらない）
  const lines = () =>
    paragraph.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top))).size
    })
  await expect.poll(lines).toBe(2)
  // 設定画面を開き、マークダウンを開いたまま変える
  await openSettings(page)
  await settingsDialog(page).getByRole("tab", { name: "マークダウン" }).click()
  const select = settingsDialog(page).getByRole("combobox", { name: "段落の中の改行" })
  await expect(select).toHaveValue("line-break")
  await select.selectOption({ label: "空白にする（GFM方式）" })
  await page.keyboard.press("Escape")
  await backToBook(page)
  await expect.poll(lines).toBe(1)
})

test("ソースのペインで Mod+Z で戻すと、自分が書いた所だけが戻り、書いていない間に AI が書いた行は残る", async ({
  page,
}) => {
  const ai = await joinedAiAuth()
  await newMarkdownBook(page)
  const field = () => pane(page, "ソース").getByRole("textbox")
  await field().click()
  await page.keyboard.type("# 見出し")
  await expect(field()).toHaveValue("# 見出し")
  const view = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as {
    entry: { id: string }
    page: string
  }
  // 書いた物が常駐に届いてから、AI が書く
  const text = async () => {
    const got = (await (await page.request.get(`/api/ai/books/${view.entry.id}`, { headers: ai })).json()) as {
      book: { lineup: unknown[] }
    }
    return pageIn<{ text?: string }>(got.book, view.page)?.text
  }
  await expect.poll(text).toBe("# 見出し")
  // 書いている間は AI が書けない（編集ロック）ので、フォーカスを外してから AI が書く
  await field().blur()
  await expect
    .poll(async () => {
      const done = await aiWrite(
        page,
        {
          action: "@matomezu/base:page-update",
          args: { fields: { find: "# 見出し", replace: "AI の行\n# 見出し" } },
          on: { page: view.page },
        },
        ai,
      )
      return (done as { ok: boolean }).ok
    })
    .toBe(true)
  await expect(field()).toHaveValue("AI の行\n# 見出し")
  await field().click()
  await page.keyboard.press("End")
  await page.keyboard.type("を足す")
  await expect(field()).toHaveValue("AI の行\n# 見出しを足す")
  await page.keyboard.press("ControlOrMeta+z")
  await expect(field()).toHaveValue("AI の行\n# 見出し")
})

test("ソースのペインで Mod+Z のすぐ後に書いた文は、消えずに残る（戻した字は戻ったまま）", async ({ page }) => {
  const ai = await joinedAiAuth()
  await page.clock.install()
  await newMarkdownBook(page)
  const field = () => pane(page, "ソース").getByRole("textbox")
  const view = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as {
    entry: { id: string }
    page: string
  }
  const stored = async () => {
    const got = (await (await page.request.get(`/api/ai/books/${view.entry.id}`, { headers: ai })).json()) as {
      book: { lineup: unknown[] }
    }
    return pageIn<{ text?: string }>(got.book, view.page)?.text
  }
  await field().click()
  // 画面の履歴の段は書く間の長さで切れるので、時計を止めて書き、段を分けたい所で進める
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000)
  await page.keyboard.type("first")
  await expect.poll(stored).toBe("first")
  await page.clock.fastForward(2000)
  await page.keyboard.type("1234567890")
  await expect.poll(stored).toBe("first1234567890")
  // 元に戻すの答えを待たずに、続けて書く
  await page.keyboard.press("ControlOrMeta+z")
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type("fin")
  await expect.poll(stored).toBe("firstfin")
  await expect(field()).toHaveValue("firstfin")
})

test("ページの設定のテーマは、マークダウンのページが選べるテーマ（標準と GitHub 風）だけを並べ、GitHub 風にすると描いた文書の字が大きくなる", async ({
  page,
}) => {
  await newMarkdownBook(page)
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.type("本文")
  const paragraph = pane(page, "プレビュー").locator("p")
  await expect(paragraph).toContainText("本文")
  await pane(page, "プレビュー").click({ button: "right", position: { x: 60, y: 120 } })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "基本設定" })
  const theme = dialog.getByLabel("テーマ")
  await expect(theme.locator("option")).toHaveText(["標準", "GitHub 風"])
  await theme.selectOption({ label: "GitHub 風" })
  await dialog.getByRole("button", { name: "閉じる" }).click()
  await expect(dialog).toBeHidden()
  await expect(paragraph).toHaveCSS("font-size", "16px")
})

test("ソースに書いている間（テキストFormにフォーカスがある間）は、AI がそのページを変えると断られ（being-edited）、フォーカスを外すと変えられる", async ({
  page,
}) => {
  await newMarkdownBook(page)
  const ai = await joinedAiAuth()
  const field = pane(page, "ソース").getByRole("textbox")
  await field.click()
  await page.keyboard.type("利用者")
  await expect(field).toHaveValue("利用者")
  const view = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as {
    entry: { id: string }
    page: string
  }
  const update = async () =>
    (
      await aiWrite(
        page,
        { action: "@matomezu/base:page-update", args: { title: "AI の題" }, on: { page: view.page } },
        ai,
      )
    ).reason as string | undefined
  await expect.poll(update).toBe("being-edited")
  await field.blur()
  await expect.poll(update).toBeUndefined()
})

// 本文を長くして、プレビューが縦にスクロールできるようにする
const LONG = Array.from({ length: 120 }, (_, i) => `段落 ${i + 1}`).join("\n\n")

// プレビューの見えている所の上の端の、倍率を当てる前の文書の位置（A4 の幅 794px で割り戻す。縮めて収めた倍率が変わっても同じ所なら同じ値）
const previewTop = (page: Page) =>
  pane(page, "プレビュー")
    .locator("[class*=scroll]")
    .evaluate(el => {
      const a = el.querySelector("article")!.getBoundingClientRect()
      return (el.getBoundingClientRect().top - a.top) / (a.width / 794)
    })

test("スクロール位置は、初めて開いたページは先頭から。スクロールしたら覚え、ほかのページに替えて戻したときと、読み直したときに前回の位置で開く", async ({
  page,
}) => {
  await newMarkdownBook(page)
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.insertText(LONG)
  const scroller = pane(page, "プレビュー").locator("[class*=scroll]")
  await expect.poll(() => scroller.evaluate(el => el.scrollHeight > el.clientHeight + 500)).toBe(true)
  await scroller.evaluate(el => {
    el.scrollTop = 700
  })
  expect(await scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  const kept = await previewTop(page)
  await expect.poll(() => urlStages(page)[0]?.s).toBeTruthy() // 覚えた位置は画面の場所に入る
  // 初めて開くページは先頭から
  await addPage(page, "マークダウン")
  await expect(page.getByRole("tab", { name: "ページ 2" })).toHaveAttribute("aria-selected", "true")
  expect(await scroller.evaluate(el => el.scrollTop)).toBe(0)
  // 戻すと前回の位置（覚えるのは倍率を当てる前の位置。本文のあるページはプレビューだけで開き直し、縮める倍率が変わっても同じ所）
  await page.getByRole("tab", { name: "ページ 1" }).click()
  await expect.poll(() => previewTop(page)).toBeCloseTo(kept, 0)
  // 読み直しても前回の位置（読み直した直後に測るペインの幅は、あとの幅と数 px 違うことがある）
  await page.reload()
  await expect(pane(page, "プレビュー")).toBeVisible()
  await expect.poll(() => previewTop(page)).toBeCloseTo(kept, -1)
})

// 右プレスメニューの台のミニマップと、その見えている範囲の四角
const map = (page: Page) => page.locator("[data-minimap=picker]")
const mapSeen = (page: Page) => map(page).locator("[data-minimap-seen]")
const previewScroller = (page: Page) => pane(page, "プレビュー").locator("[class*=scroll]")
const sourceScroller = (page: Page) => pane(page, "ソース").locator("[class*=scroll]").first()

// プレビューのペインの上（無ければ上の行の真ん中）で右ボタンを長押しして、右プレスメニューを出す（ソースのペインは字の右クリックのまま）
async function openPicker(page: Page) {
  const shown = (await pane(page, "プレビュー").count()) > 0
  const box = (await (shown
    ? pane(page, "プレビュー")
    : page.getByRole("toolbar", { name: "ペイン" }).locator("..")
  ).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + (shown ? 200 : box.height / 2))
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
}

test("ミニマップと拡大縮小は、プレビューを見せている間だけ出て、プレビューにだけ効く。ソースだけにすると出ない", async ({
  page,
}) => {
  await newMarkdownBook(page)
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.insertText(LONG)
  await page.mouse.click(1, 1)
  const article = pane(page, "プレビュー").locator("article")
  await expect(article.getByText("段落 120")).toBeAttached()
  // 左右に並べている間: ミニマップに描いた文書のブロックが出て、拡大するとプレビューだけが大きくなる
  await openPicker(page)
  await expect(map(page)).toBeVisible()
  await expect.poll(() => map(page).locator("rect").count()).toBeGreaterThan(10)
  const width = async () => (await article.boundingBox())!.width
  const w = await width()
  const line = pane(page, "ソース").getByRole("textbox")
  const fontSize = () => line.evaluate(el => el.getBoundingClientRect().height)
  const sourceHeight = await fontSize()
  await map(page).getByRole("button", { name: "拡大" }).click()
  await expect(map(page).getByTitle("倍率")).toHaveText("110%")
  await expect.poll(width).toBeCloseTo(w * 1.1, 0)
  expect(await fontSize()).toBe(sourceHeight)
  await page.keyboard.press("Escape")
  // ソースだけ: ミニマップは出ない（右プレスメニューは出る）
  await page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "ソース", exact: true }).click()
  await openPicker(page)
  await expect(map(page)).toHaveCount(0)
  await page.keyboard.press("Escape")
  // プレビューに戻すと、倍率は残っている
  await page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "左右に並べる" }).click()
  await expect.poll(width).toBeCloseTo(w * 1.1, 0)
})

test("ソースの上で Ctrl+ホイールを回すと、プレビューが拡大縮小する。ミニマップで動かしてもソースは動かない", async ({
  page,
}) => {
  await newMarkdownBook(page)
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.insertText(LONG)
  const article = pane(page, "プレビュー").locator("article")
  await expect(article.getByText("段落 120")).toBeAttached()
  const w = (await article.boundingBox())!.width
  const box = (await pane(page, "ソース").boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + 200)
  await page.keyboard.down("ControlOrMeta")
  await page.mouse.wheel(0, -100)
  await page.keyboard.up("ControlOrMeta")
  await expect.poll(async () => (await article.boundingBox())!.width).toBeGreaterThan(w * 1.1)
  // ミニマップの四角を下へ引くとプレビューがスクロールし、ソースはそのまま
  const source = await sourceScroller(page).evaluate(el => el.scrollTop)
  await openPicker(page)
  const seen = (await mapSeen(page).boundingBox())!
  await page.mouse.move(seen.x + seen.width / 2, seen.y + seen.height / 2)
  await page.mouse.down()
  await page.mouse.move(seen.x + seen.width / 2, seen.y + seen.height / 2 + 40, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => previewScroller(page).evaluate(el => el.scrollTop)).toBeGreaterThan(100)
  expect(await sourceScroller(page).evaluate(el => el.scrollTop)).toBe(source)
})

test("ソースをスクロールすると、プレビューは同じ段落を上端に合わせて付いて行く。前に行を足したあとも合う", async ({
  page,
}) => {
  await newMarkdownBook(page)
  const field = pane(page, "ソース").getByRole("textbox")
  await field.click()
  await page.keyboard.insertText(LONG)
  await expect(pane(page, "プレビュー").getByText("段落 120", { exact: true })).toBeAttached()
  // 段落 n の行（空の行を挟むので 2 行に 1 つ。extra は前に足した行の数）をソースの上端に合わせ、プレビューのその段落の上端とのずれを返す
  const gap = async (n: number, extra: number) => {
    await sourceScroller(page).evaluate(
      (el, line) => {
        const look = getComputedStyle(el.querySelector("textarea")!)
        el.scrollTop = Number.parseFloat(look.paddingTop) + line * Number.parseFloat(look.lineHeight)
      },
      (n - 1) * 2 + extra,
    )
    return pane(page, "プレビュー")
      .getByText(`段落 ${n}`, { exact: true })
      .evaluate(el =>
        Math.abs(el.getBoundingClientRect().top - el.closest("[class*=scroll]")!.getBoundingClientRect().top),
      )
  }
  await expect.poll(() => gap(60, 0)).toBeLessThan(6)
  await field.press(TO_TEXT_START)
  await page.keyboard.insertText("足した行\n\n")
  await expect(pane(page, "プレビュー").getByText("足した行")).toBeAttached()
  await expect.poll(() => gap(80, 2)).toBeLessThan(6)
  await expect.poll(() => gap(30, 2)).toBeLessThan(6)
})

test("倍率を変えてからページを替えて戻しても、プレビューは前と同じ所を見せる", async ({ page }) => {
  await newMarkdownBook(page)
  await pane(page, "ソース").getByRole("textbox").click()
  await page.keyboard.insertText(LONG)
  const scroller = previewScroller(page)
  await expect.poll(() => scroller.evaluate(el => el.scrollHeight > el.clientHeight + 500)).toBe(true)
  await scroller.evaluate(el => {
    el.scrollTop = 700
  })
  await expect.poll(() => urlStages(page)[0]?.s).toBeTruthy()
  const was = await previewTop(page)
  await addPage(page, "マークダウン")
  await expect(page.getByRole("tab", { name: "ページ 2" })).toHaveAttribute("aria-selected", "true")
  await openPicker(page)
  await map(page).getByRole("button", { name: "拡大" }).click()
  await map(page).getByRole("button", { name: "拡大" }).click()
  await expect(map(page).getByTitle("倍率")).toHaveText("120%")
  await page.keyboard.press("Escape")
  await page.getByRole("tab", { name: "ページ 1" }).click()
  // WebKit はスクロールの位置を画面の整数の px に丸める。ページの px では 1 を超えることがあるので、2 の内で比べる
  await expect.poll(async () => Math.abs((await previewTop(page)) - was)).toBeLessThan(2)
})
