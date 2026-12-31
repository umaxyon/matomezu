// HTML のページ: AI の HTML を紙の幅の枠に描き、中身に合わせて下へ伸びる。スクリプトは動かず、外から物を読み込まない。
// リンクは親が扱う（外のリンクは新しいタブ、#… は文書の中へスクロール）。鳥ツールで字を選ぶと、そのそばにスタンドが出て、伝言は原文の字の所に付く。
// 検索の当たりは枠の中で光る。右クリックで HTML のページのメニューが出て、枠の中を押すと閉じる。右ボタンの長押しで右プレスメニューが出る。
// 紙は置かないが、スクロールする所（base/scroll-surface）で、ミニマップと拡大縮小が使える
import { drawingPage, testBook, testPage } from "../test/lineup"
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { afterFrames } from "./helpers/frames"
import { noteText, tellStand } from "./helpers/note"
import { addBox, items } from "./helpers/paper"
import { countDrags, dragSelect } from "./helpers/text-drag"
import { picker, switchTool } from "./helpers/tool-picker"
import { openFirstBook } from "./helpers/url"

const HTML = `<!doctype html><html><head><style>@import url("/api/html-external-import.css");
@font-face{font-family:Peek;src:url("/api/html-external-font.woff2")} h1{color:rgb(200,0,0);font-family:Peek,sans-serif} .tall{height:1500px}</style>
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
const iframeOf = (page: Page) => page.locator("iframe[title='説明']")
// WebKit は枠の手前の紙が押すのを受ける。枠の中の要素を目印に、倍率を含めた画面の位置で押す
async function clickInPaper(page: Page, selector: string, button: "left" | "right" = "left") {
  const el = frameOf(page).locator(selector)
  await expect(el).toBeVisible()
  await el.scrollIntoViewIfNeeded()
  const at = await iframeOf(page).evaluate((frame: HTMLIFrameElement, selector) => {
    const box = frame.getBoundingClientRect()
    const r = frame.contentDocument!.querySelector(selector)!.getBoundingClientRect()
    const scale = box.width / frame.contentWindow!.innerWidth
    return { x: box.left + (r.left + r.width / 2) * scale, y: box.top + (r.top + r.height / 2) * scale }
  }, selector)
  await page.mouse.click(at.x, at.y, { button })
}

// 右ボタンの長押しで出すミニマップの台（拡大縮小の帯も入る）と、見えている範囲の四角
const map = (page: Page) => page.locator("[data-minimap=picker]")
const seen = (page: Page) => map(page).locator("[data-minimap-seen]")

// 枠の上で右ボタンを長押しして、右プレスメニューとミニマップを出す
async function openPicker(page: Page) {
  const box = (await iframeOf(page).boundingBox())!
  await page.mouse.move(box.x + 300, Math.max(box.y, 0) + 200)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await expect(map(page)).toBeVisible()
}

// 文書をスクロールする所の、スクロールした量
const scrolled = (page: Page) =>
  iframeOf(page).evaluate((frame: HTMLIFrameElement) => {
    let el = frame.parentElement
    while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement
    return el?.scrollTop ?? 0
  })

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
  await context.route("**/api/html-external-*", route => {
    outside.push(route.request().url())
    return route.abort()
  })
  await openFirstBook(page)
  const frame = frameOf(page)
  await expect(frame.getByRole("heading", { name: "報告 & 予定" })).toBeVisible()
  await expect(frame.getByRole("heading", { name: "報告 & 予定" })).toHaveCSS("color", "rgb(200, 0, 0)")
  const iframe = page.locator("iframe[title='説明']")
  await expect(iframe).toHaveAttribute("sandbox", "allow-same-origin")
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
  await clickInPaper(page, 'a[href="#end"]')
  await expect(frame.getByText("終わり", { exact: true })).toBeInViewport()
  await context.route("https://example.com/**", route => route.fulfill({ body: "outside" }))
  const opened = context.waitForEvent("page")
  await clickInPaper(page, 'a[href="https://example.com/"]')
  expect((await opened).url()).toBe("https://example.com/")
})

async function expectNoteOnWord(page: Page, ai: Awaited<ReturnType<typeof joinedAiAuth>>, y: number) {
  await expect(tellStand(page)).toBeVisible()
  const stand = (await tellStand(page).boundingBox())!
  expect(Math.abs(stand.y - y)).toBeLessThan(80)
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
}

test("鳥ツールで字を選ぶと、その字のそばにスタンドが出る。伝言は原文の字の所に付く", { tag: "@chromium" }, async ({
  page,
}) => {
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  await switchTool(page, "@matomezu/base:bird")
  await expect(frameOf(page).getByText("午後")).toHaveCSS("cursor", /url\(.*\) 2 2, default/)
  const { from, to } = await wordEnds(page, "会議を")
  await dragSelect(page, from, to)
  await expectNoteOnWord(page, ai, to.y)
})

test("鳥ツールで字を選んで出たスタンドは、書きかけが無ければ枠の中を押すと閉じる", { tag: "@chromium" }, async ({
  page,
}) => {
  await joinedAiAuth() // 鳥ツールは、参加した AI がいるときに選べる
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  await switchTool(page, "@matomezu/base:bird")
  const { from, to } = await wordEnds(page, "会議を")
  await dragSelect(page, from, to)
  await expect(tellStand(page)).toBeVisible()
  // 枠の中の押しは外の文書へ届かないので、枠の文書でも受けて閉じる
  await frameOf(page).getByRole("heading", { name: "報告 & 予定" }).click()
  await expect(tellStand(page)).toHaveCount(0)
})

// Chromium は枠の中で押したまま動かすのに CDP が要る（上の 2 件）。WebKit は手前の紙で受けて字を選ぶ
test("WebKit で紙の上から枠の字を選び、鳥ツールで伝言を付ける", async ({ page, browserName }) => {
  test.skip(browserName !== "webkit", "枠内のイベントが届かない WebKit の操作")
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  await switchTool(page, "@matomezu/base:bird")
  await expect(frameOf(page).getByText("午後")).toHaveCSS("cursor", /url\(.*\) 2 2, default/)
  const { from, to } = await wordEnds(page, "会議を")
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await page.mouse.up()
  await expectNoteOnWord(page, ai, to.y)
})

test("右クリックで HTML のページのメニューが出る。枠の中を押すと閉じる", async ({ page }) => {
  await openFirstBook(page)
  await clickInPaper(page, "b", "right")
  await expect(page.getByRole("menuitem", { name: "基本設定…" })).toBeVisible()
  // 枠の中の押しは外の文書へ届かないので、枠の文書でも受けて閉じる
  await clickInPaper(page, "h1")
  await expect(page.getByRole("menu")).toHaveCount(0)
})

test("枠の中で右ボタンを長押しすると、右プレスメニューとミニマップと拡大縮小の帯が出て、右クリックのメニューは出ない。そのあとの短い右クリックはメニューを出す", async ({
  page,
}) => {
  await openFirstBook(page)
  const { from } = await wordEnds(page, "会議を")
  await page.mouse.move(from.x, from.y)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await expect(picker(page).getByRole("button", { name: "選択ツール" })).toHaveAttribute("aria-pressed", "true")
  await page.mouse.up({ button: "right" })
  await expect(map(page).getByRole("img", { name: "ミニマップ" })).toBeVisible()
  await expect(map(page).getByTitle("倍率")).toHaveText("100%")
  await expect(seen(page)).toBeVisible()
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(picker(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(picker(page)).toHaveCount(0)
  // 長押しのあとでも、枠の中の短い右クリックはメニューを出す
  await page.mouse.click(from.x, from.y, { button: "right" })
  await expect(page.getByRole("menuitem", { name: "基本設定…" })).toBeVisible()
})

test("枠の中で動かしたあとに Space を押すと、右プレスメニューは今のポインタの所に出る（枠に入る前の位置でない）", async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  const box = (await iframeOf(page).boundingBox())!
  // 枠の外（左の余白）から枠の中へ入り、中で大きく動かす
  await page.mouse.move(box.x - 100, 300)
  await clickInPaper(page, "b")
  const at = { x: box.x + 600, y: 500 }
  await page.mouse.move(at.x, at.y, { steps: 5 })
  await page.keyboard.press("Space")
  await expect(picker(page)).toBeVisible()
  const select = (await picker(page).getByRole("button", { name: "選択ツール" }).boundingBox())!
  expect(Math.abs(select.y + select.height - at.y)).toBeLessThan(60)
  expect(Math.abs(select.x + select.width / 2 - at.x)).toBeLessThan(150)
})

test("枠の中で押したキーも効く: Mod+F で検索を開き、当たりは枠の中で光り、1 つ置換は押せない。枠の上のホイールで紙がスクロールする", async ({
  page,
}) => {
  await openFirstBook(page)
  const iframe = page.locator("iframe[title='説明']")
  await clickInPaper(page, "b")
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

test("拡大縮小の帯で、文書が倍率どおりに大きく・小さくなる。初めの位置に戻すと 100% で上の端、収めると文書の全体が入る倍率（30% より小さくしない）で上の端を見せる", async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  const width = async () => (await iframeOf(page).boundingBox())!.width
  const w = await width()
  await openPicker(page)
  const level = map(page).getByTitle("倍率")
  await map(page).getByRole("button", { name: "拡大" }).click()
  await expect(level).toHaveText("110%")
  await expect.poll(width).toBeCloseTo(w * 1.1, 0)
  await map(page).getByRole("button", { name: "縮小" }).click()
  await map(page).getByRole("button", { name: "縮小" }).click()
  await expect(level).toHaveText("90%")
  await expect.poll(width).toBeCloseTo(w * 0.9, 0)
  // 戻す: 倍率 1 で、文書の上の端
  await map(page).getByRole("button", { name: "初めの位置に戻す" }).click()
  await expect(level).toHaveText("100%")
  await expect.poll(width).toBeCloseTo(w, 0)
  await expect.poll(() => scrolled(page)).toBe(0)
  // 収める: 文書は表示領域より長いので小さくなり、上の端から見せる
  await map(page).getByRole("button", { name: "ページ全体を収める" }).click()
  await expect.poll(width).toBeLessThan(w * 0.9)
  const z = Number((await level.textContent())!.replace("%", "")) / 100
  expect(z).toBeGreaterThanOrEqual(0.3)
  await expect.poll(() => scrolled(page)).toBe(0)
})

test("ミニマップの見えている範囲の四角をドラッグすると、文書がスクロールする", async ({ page }) => {
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  await openPicker(page)
  const before = (await iframeOf(page).boundingBox())!.y
  const box = (await seen(page).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 40, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await iframeOf(page).boundingBox())!.y).toBeLessThan(before - 100)
})

test("枠の中で Ctrl+ホイールを回すと倍率が変わり、ポインタの下の文書の点は上下に動かない", async ({ page }) => {
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  const box = (await iframeOf(page).boundingBox())!
  const at = { x: box.x + 300, y: Math.max(box.y, 0) + 250 }
  // ポインタの下の文書の点の高さ（倍率を当てる前の座標）
  const under = async () => {
    const b = (await iframeOf(page).boundingBox())!
    return (at.y - b.y) / (b.width / box.width)
  }
  const was = await under()
  await page.mouse.move(at.x, at.y)
  await page.keyboard.down("ControlOrMeta")
  await page.mouse.wheel(0, -100)
  await page.keyboard.up("ControlOrMeta")
  await expect.poll(async () => (await iframeOf(page).boundingBox())!.width).toBeGreaterThan(box.width * 1.1)
  // 縦は保つ。横は、文書の幅が見える所に入る間は真ん中に置くので見ない
  await expect.poll(under).toBeCloseTo(was, -1)
})

test("倍率を変えても、#… のリンクと検索の当たりは、その所を見せる", async ({ page }) => {
  await openFirstBook(page)
  await expect(frameOf(page).getByText("午後")).toBeVisible()
  await openPicker(page)
  for (const _ of Array(3)) await map(page).getByRole("button", { name: "拡大" }).click()
  await expect(map(page).getByTitle("倍率")).toHaveText("130%")
  await page.keyboard.press("Escape")
  await expect(map(page)).toHaveCount(0)
  // 枠の中の要素 selector が、文書をスクロールする所に見えているか（倍率を当てた枠の中の物は、Playwright の位置が CSS の zoom を数えないので、自分で測る）
  const shown = (selector: string) =>
    iframeOf(page).evaluate((frame: HTMLIFrameElement, selector) => {
      let pane = frame.parentElement
      while (pane && pane.scrollHeight <= pane.clientHeight) pane = pane.parentElement
      const view = pane!.getBoundingClientRect()
      const at = frame.getBoundingClientRect()
      const scale = at.width / frame.contentWindow!.innerWidth
      const r = frame.contentDocument!.querySelector(selector)!.getBoundingClientRect()
      const top = at.top + r.top * scale
      return top >= view.top && top + r.height * scale <= view.bottom
    }, selector)
  await expect.poll(() => shown("#end")).toBe(false)
  await clickInPaper(page, 'a[href="#end"]')
  await expect.poll(() => shown("#end")).toBe(true)
  await expect.poll(() => shown("b")).toBe(false)
  // 検索の当たり（上の段落の字）を見せる（キーは枠の中で押したまま）
  await page.keyboard.press("ControlOrMeta+f")
  const dialog = page.getByRole("dialog", { name: "検索ダイアログ" })
  await dialog.getByRole("textbox").first().fill("明日")
  await expect.poll(() => shown("b")).toBe(true)
})

test.describe("テキストFormのあるページ", () => {
  test.use({
    books: [
      testBook("b1", "メモ", [
        testPage("@matomezu/html:html", "h1", {
          title: "説明",
          orientation: "portrait",
          html: '<p>名前</p><input value="">',
        }),
        drawingPage("d1", { title: "図" }),
      ]),
    ],
  })

  test("枠の中のテキストFormで打ったキーは字になり、ステージのキー（右プレスメニュー・元に戻す）として働かない", {
    tag: "@chromium",
  }, async ({ page }) => {
    await openFirstBook(page)
    const tab = (name: string) => page.locator("[data-page-tabs]").getByText(name, { exact: true })
    await tab("図").click()
    await addBox(page, 200, 150, "残す箱")
    await tab("説明").click()
    const field = frameOf(page).locator("input")
    await field.click()
    await page.keyboard.type("ab cd")
    await expect(field).toHaveValue("ab cd")
    await expect(picker(page)).toHaveCount(0)
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.type("x")
    await expect(field).toHaveValue("x")
    await page.keyboard.press("ControlOrMeta+z")
    await expect(field).not.toHaveValue("x")
    await tab("図").click()
    await expect(items(page)).toHaveText("残す箱")
  })
})
