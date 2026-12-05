// HTML のページ: AI の HTML を紙の幅の枠に描き、中身に合わせて下へ伸びる。スクリプトは動かず、外から物を読み込まない。
// リンクは親が扱う（外のリンクは新しいタブ、#… は文書の中へスクロール）。鳥の道具で字を選ぶと、そのそばにスタンドが出て、伝言は原文の字の所に付く。
// 検索の当たりは枠の中で光る。右クリックで HTML のページのメニューが出て、枠の中を押すと閉じる。右ボタンの長押しで道具のアイコンが出る
import { testBook, testPage } from "../test/lineup"
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { afterFrames } from "./helpers/frames"
import { noteText, tellStand } from "./helpers/note"
import { countDrags, dragSelect } from "./helpers/text-drag"
import { picker, switchTool } from "./helpers/tool-picker"
import { openFirstBook } from "./helpers/url"

const HTML = `<!doctype html><html><head><style>@import url("/api/m0140-import.css");
@font-face{font-family:Peek;src:url("/api/m0140-font.woff2")} h1{color:rgb(200,0,0);font-family:Peek,sans-serif} .tall{height:1500px}</style>
<script>document.title="ran"</script></head><body>
<h1 id="top">報告 &amp; 予定</h1>
<p>明日の会議を<b>午後</b>に移す話をしたい。</p>
<p><a href="#end">終わりへ</a> <a href="https://example.com/">外へ</a></p>
<img src="https://example.com/x.png" alt="外の画像">
<div class="tall"></div>
<p id="end">終わり</p>
</body></html>`

test.use({
  books: [
    testBook("b1", "メモ", [
      testPage("@matomezu/html:html", "h1", { title: "説明", orientation: "portrait", html: HTML }),
    ]),
  ],
})

const frameOf = (page: Page) => page.frameLocator("iframe[title='説明']")

// 枠の中の字 word の、頭と終わりの画面の位置（外の窓の位置）
async function wordEnds(page: Page, word: string) {
  const box = (await page.locator("iframe[title='説明']").boundingBox())!
  const at = await page.locator("iframe[title='説明']").evaluate((frame: HTMLIFrameElement, word) => {
    const doc = frame.contentDocument!
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = (n as Text).data.indexOf(word)
      if (i < 0) continue
      const range = doc.createRange()
      range.setStart(n, i)
      range.setEnd(n, i + word.length)
      const r = range.getBoundingClientRect()
      return { left: r.left, right: r.right, y: r.top + r.height / 2 }
    }
    throw new Error(`no ${word}`)
  }, word)
  return { from: { x: box.x + at.left + 1, y: box.y + at.y }, to: { x: box.x + at.right - 1, y: box.y + at.y } }
}

test("AI の HTML を紙の幅で描き、中身に合わせて伸びる。スクリプトは動かず、外の画像も、同じオリジンの CSS と字も読まない", async ({
  page,
  context,
}) => {
  // 出て行った頼み（CSP で止めた物は、出る前に止まるのでここに来ない）
  const outside: string[] = []
  await context.route("https://example.com/**", route => {
    outside.push(route.request().url())
    return route.abort()
  })
  await context.route("**/api/m0140-*", route => {
    outside.push(route.request().url())
    return route.abort()
  })
  await openFirstBook(page)
  const frame = frameOf(page)
  await expect(frame.getByRole("heading", { name: "報告 & 予定" })).toBeVisible()
  await expect(frame.getByRole("heading", { name: "報告 & 予定" })).toHaveCSS("color", "rgb(200, 0, 0)")
  const iframe = page.locator("iframe[title='説明']")
  expect((await iframe.boundingBox())!.width).toBeCloseTo(794, -1)
  await expect.poll(async () => (await iframe.boundingBox())!.height).toBeGreaterThan(1500)
  expect(await iframe.evaluate((f: HTMLIFrameElement) => f.contentDocument!.title)).not.toBe("ran")
  expect(await iframe.evaluate((f: HTMLIFrameElement) => f.contentDocument!.querySelector("script"))).toBeNull()
  // matomezu の字のファイルは読める
  await expect
    .poll(() =>
      iframe.evaluate(async (f: HTMLIFrameElement) => {
        const doc = f.contentDocument!
        await doc.fonts.ready
        return [...doc.fonts].some(face => face.family.includes("Noto Sans JP") && face.status === "loaded")
      }),
    )
    .toBe(true)
  expect(outside).toEqual([])
})

test("#… のリンクは文書の中へスクロールし、外のリンクは新しいタブで開く", async ({ page, context }) => {
  await openFirstBook(page)
  const frame = frameOf(page)
  await frame.getByRole("link", { name: "終わりへ" }).click()
  await expect(frame.getByText("終わり", { exact: true })).toBeInViewport()
  await context.route("https://example.com/**", route => route.fulfill({ body: "outside" }))
  const opened = context.waitForEvent("page")
  await frame.getByRole("link", { name: "外へ" }).click()
  expect((await opened).url()).toBe("https://example.com/")
})

test("鳥の道具で字を選ぶと、その字のそばにスタンドが出る。伝言は原文の字の所に付く", { tag: "@chromium" }, async ({
  page,
}) => {
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  await switchTool(page, "@matomezu/base:bird")
  await expect(frameOf(page).getByText("午後")).toHaveCSS("cursor", /url\(.*\) 2 2, default/)
  const { from, to } = await wordEnds(page, "会議を")
  await dragSelect(page, from, to)
  await expect(tellStand(page)).toBeVisible()
  const stand = (await tellStand(page).boundingBox())!
  expect(Math.abs(stand.y - to.y)).toBeLessThan(80)
  await noteText(tellStand(page)).fill("ここを直して")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(page.getByRole("button", { name: "伝言を開く" })).toBeVisible()
  const read = (await (await page.request.get("/api/ai/pages/h1", { headers: ai })).json()) as {
    annotations: { anchors: unknown[] }[]
  }
  const [span] = (read.annotations[0]?.anchors ?? []) as { field: string; start: number; end: number }[]
  expect(span?.field).toBe("html")
  expect(HTML.slice(span?.start, span?.end)).toBe("会議を")
  // 付いた字は枠の中で薄く塗る
  await expect
    .poll(() =>
      page
        .locator("iframe[title='説明']")
        .evaluate(
          (f: HTMLIFrameElement) =>
            (f.contentWindow as Window & typeof globalThis).CSS.highlights.get("matomezu-span")?.size ?? 0,
        ),
    )
    .toBe(1)
})

test("右クリックで HTML のページのメニューが出る。枠の中を押すと閉じる", async ({ page }) => {
  await openFirstBook(page)
  await frameOf(page).getByText("午後").click({ button: "right" })
  await expect(page.getByRole("menuitem", { name: "ページの設定" })).toBeVisible()
  // 枠の中の押しは外の文書へ届かないので、枠の文書でも受けて閉じる
  await frameOf(page).getByRole("heading", { name: "報告 & 予定" }).click()
  await expect(page.getByRole("menu")).toHaveCount(0)
})

test("枠の中で右ボタンを長押しすると、道具のアイコンが出て、右クリックのメニューは出ない。そのあとの短い右クリックはメニューを出す", async ({
  page,
}) => {
  await openFirstBook(page)
  const { from } = await wordEnds(page, "会議を")
  await page.mouse.move(from.x, from.y)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await expect(picker(page).getByRole("button", { name: "選択ツール" })).toHaveAttribute("aria-pressed", "true")
  await page.mouse.up({ button: "right" })
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(picker(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(picker(page)).toHaveCount(0)
  // 長押しのあとでも、枠の中の短い右クリックはメニューを出す
  await page.mouse.click(from.x, from.y, { button: "right" })
  await expect(page.getByRole("menuitem", { name: "ページの設定" })).toBeVisible()
})

test("枠の中で押したキーも効く: Mod+F で検索を開き、当たりは枠の中で光り、1 つ置換は押せない。枠の上のホイールで紙がスクロールする", async ({
  page,
}) => {
  await openFirstBook(page)
  const iframe = page.locator("iframe[title='説明']")
  await frameOf(page).getByText("午後").click()
  await page.keyboard.press("ControlOrMeta+f")
  const dialog = page.getByRole("dialog", { name: "検索ダイアログ" })
  await expect(dialog).toBeVisible()
  await dialog.getByRole("textbox").first().fill("予定")
  const lit = (name: string) =>
    iframe.evaluate(
      (f: HTMLIFrameElement, name) =>
        (f.contentWindow as Window & typeof globalThis).CSS.highlights.get(name)?.size ?? 0,
      name,
    )
  await expect.poll(() => lit("matomezu-search")).toBe(1)
  await expect.poll(() => lit("matomezu-search-current")).toBe(1)
  // 当たりが HTML のページにある間は、1 つ置換を押せない
  await page.keyboard.press("ControlOrMeta+h")
  await expect(dialog.getByRole("button", { name: "1 つ置換" })).toBeDisabled()
  await page.keyboard.press("Escape")
  const top = (await iframe.boundingBox())!.y
  const box = (await iframe.boundingBox())!
  await page.mouse.move(box.x + 100, Math.max(box.y, 0) + 200)
  await page.mouse.wheel(0, 600)
  await expect.poll(async () => (await iframe.boundingBox())!.y).toBeLessThan(top - 300)
})

test("枠の中のリンクを引いても、HTML のドラッグを始めない", { tag: "@chromium" }, async ({ page }) => {
  await openFirstBook(page)
  const link = frameOf(page).getByRole("link", { name: "外へ" })
  await expect(link).toBeVisible()
  const from = (await link.boundingBox())!
  const dragged = await countDrags(page)
  const at = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
  await dragSelect(page, at, { x: at.x + 60, y: at.y + 60 })
  await afterFrames(page)
  expect(await dragged()).toBe(0)
})

test("枠の中で選んだ字を引いても、HTML のドラッグを始めず、押した所から字を選び直す", { tag: "@chromium" }, async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  const { from, to } = await wordEnds(page, "会議を")
  await dragSelect(page, from, to)
  const selected = () =>
    page
      .locator("iframe[title='説明']")
      .evaluate((frame: HTMLIFrameElement) => String(frame.contentDocument!.getSelection()))
  await expect.poll(selected).toBe("会議を")
  const dragged = await countDrags(page)
  const again = await wordEnds(page, "議を")
  await dragSelect(page, again.from, again.to)
  await afterFrames(page)
  expect(await dragged()).toBe(0)
  await expect.poll(selected).toBe("議を")
})
