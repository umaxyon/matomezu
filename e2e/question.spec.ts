// クエスチョンの問いの画面: 問いの文はマークダウンで描き、題と文はなぞって選べる。説明のページは、問いの文の下の札から開く
import { expect, test } from "./fixtures"
import { aiPerform, fullIds } from "./helpers/ai"
import { dragSelect } from "./helpers/text-drag"
import { openFirstBook, stagesUrl } from "./helpers/url"

test("問いの文の **太字** は太字で出て、題と文はなぞって選べる。説明のページの札を押して［開く］を選ぶと、そのページを開く", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  const made = await aiPerform(page, {
    action: "@matomezu/base:worker-page-add",
    args: { type: "@matomezu/markdown:markdown", title: "前提の説明", fields: { text: "# 前提" } },
  })
  expect(made, JSON.stringify(made)).toMatchObject({ ok: true })
  const detail = (made.result as { page: string }).page
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: {
      title: "配置の相談",
      questions: [{ title: "配置の問い", question: "一覧の列は**どちら**に置きますか", detail }],
    },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  const bold = page.locator("strong", { hasText: "どちら" })
  await expect(bold).toBeVisible()
  await expect(page.getByText("**どちら**")).toHaveCount(0)

  const selected = () => page.evaluate(() => String(document.getSelection()))
  const title = page.getByRole("heading", { name: "配置の問い" })
  const box = (await title.boundingBox())!
  await dragSelect(
    page,
    { x: box.x + 1, y: box.y + box.height / 2 },
    { x: box.x + box.width - 1, y: box.y + box.height / 2 },
  )
  await expect.poll(selected).toContain("配置の問い")
  const text = (await bold.locator("xpath=ancestor::p[1]").boundingBox())!
  await dragSelect(
    page,
    { x: text.x + 1, y: text.y + text.height / 2 },
    { x: text.x + text.width - 1, y: text.y + text.height / 2 },
  )
  await expect.poll(selected).toContain("どちら")

  await page.getByRole("button", { name: /詳しくは\s*前提の説明/ }).click()
  await page.getByRole("menuitem", { name: "開く", exact: true }).click()
  await expect(page.getByRole("heading", { name: "前提", exact: true })).toBeVisible()
})

// 8×6 の PNG（貼り付けに使う）
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGNQaFiAFTEMpAQAfZU8AWKo3u8AAAAASUVORK5CYII="

test("補足のテキストエリアに画像を貼ると添わり、［添付＋］で選んで足し、3 枚で［添付＋］が消える。添えた画像はすぐ答えに入り、読み直しても残る", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: { title: "見た目の相談", questions: [{ title: "見た目の問い", question: "どこが崩れていますか" }] },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as {
    book: string
    binder: string
    pages: string[]
  }
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  const area = page.getByRole("textbox", { name: "ほかの答え・補足" })
  await expect(area).toBeEditable()
  const thumbs = page.getByRole("list", { name: "画像" }).getByRole("listitem")
  // 貼り付け（クリップボードに画像のファイルだけを載せた paste をテキストエリアに起こす）
  const paste = () =>
    area.evaluate(async (el, png) => {
      const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([bytes], "shot.png", { type: "image/png" }))
      el.focus()
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
    }, PNG)
  await paste()
  await expect(thumbs).toHaveCount(1)
  await area.fill("表の右端")

  // 選んで足す画像（色を替えた SVG。中身が違うので別の画像になる）
  const svg = (color: string) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6"><rect width="8" height="6" fill="${color}"/></svg>`,
    )
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "添付＋" }).click()
  await (await chooser).setFiles([
    { name: "a.svg", mimeType: "image/svg+xml", buffer: svg("#c00") },
    { name: "b.svg", mimeType: "image/svg+xml", buffer: svg("#0c0") },
  ])
  await expect(thumbs).toHaveCount(3)
  await expect(page.getByRole("button", { name: "添付＋" })).toHaveCount(0)
  await page.screenshot({ path: "e2e/.results/question-images.png" })

  await page.reload()
  await expect(thumbs).toHaveCount(3)
  await expect(area).toHaveValue("表の右端")
  await page.getByRole("button", { name: "画像 2 を外す" }).click()
  await expect(thumbs).toHaveCount(2)
  await expect(page.getByRole("button", { name: "添付＋" })).toBeVisible()
})

test("ステージが狭く列が左に寄っても、［答えずに閉じる］は左下に浮かぶ道具の切り替えと重ならない", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 })
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: { title: "狭い所の相談", questions: [{ title: "問い", question: "どちらにしますか" }] },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as {
    book: string
    binder: string
    pages: string[]
  }
  await page.goto(stagesUrl([{ book, page: pages[0]! }]))
  const close = page.getByRole("button", { name: "答えずに閉じる" })
  const tool = page.getByRole("button", { name: "選択ツール" })
  await expect(close).toBeVisible()
  await expect(tool).toBeVisible()
  const c = (await close.boundingBox())!
  const s = (await tool.boundingBox())!
  // 縦は重なる高さにあり、横で離れている
  expect(c.y < s.y + s.height && s.y < c.y + c.height).toBe(true)
  expect(c.x).toBeGreaterThanOrEqual(s.x + s.width)
})

test("サブミットは、常駐が答えるまで「送っています」を出し、断られたら「送れませんでした」に替わる。もう一度サブミットすると回答済みになる", async ({
  page,
}) => {
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: {
      title: "配置の相談",
      questions: [
        {
          title: "配置の問い",
          question: "どちらに置きますか",
          choices: { pick: "one", options: [{ label: "左" }, { label: "右" }] },
        },
      ],
    },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  await page.getByText("左", { exact: true }).first().click()
  await page.getByRole("button", { name: "次へ", exact: true }).click()

  // 1 度目だけ、無いシートに替えて常駐に断らせる。どちらも、放すまで常駐へ送らない
  let refuse = true
  const held: (() => void)[] = []
  const release = async (nth: number) => {
    await expect.poll(() => held.length).toBe(nth) // 送った物が届いて止まるのを待ってから放す
    held[nth - 1]?.()
  }
  await page.route("**/api/perform", async route => {
    const body = route.request().postData() ?? ""
    if (!body.includes("answer-sheet-settle")) return route.continue()
    await new Promise<void>(go => {
      held.push(go)
    })
    const sent = refuse ? body.replace('"outcome":"submitted"', '"outcome":"submitted","sheet":"nope"') : body
    refuse = false
    await route.continue({ postData: sent })
  })
  const sending = page.getByText("送っています", { exact: true })
  const answered = page.getByText("回答済み", { exact: true })
  await page.getByRole("button", { name: "サブミット", exact: true }).click()
  await expect(sending).toBeVisible()
  await expect(answered).toHaveCount(0)
  await release(1)
  await expect(page.getByText("送れませんでした", { exact: true })).toBeVisible()
  await expect(page.getByText("選んだ答えは残っています")).toBeVisible()
  await expect(answered).toHaveCount(0)

  await page.getByRole("button", { name: "もう一度サブミット" }).click()
  await expect(sending).toBeVisible()
  await release(2)
  await expect(answered).toBeVisible()
  await expect(page.getByRole("button", { name: "閉じる", exact: true })).toBeVisible()
})
