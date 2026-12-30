// クエスチョンの問いの画面: 問いの文はマークダウンで描き、題と文はなぞって選べる。説明のページは、問いの文の下の札から開く
import { expect, type Locator, test } from "./fixtures"
import { aiPerform, fullIds, userPerform } from "./helpers/ai"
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
  // 枠に入る画像は元の大きさで出て、切り替えのボタンは無い
  await page.getByRole("button", { name: "画像 2 を大きく見る" }).click()
  const large = page.getByRole("dialog", { name: "画像 2 / 3" })
  await expect(large.locator("img")).toHaveJSProperty("offsetWidth", 8)
  await expect(large.getByRole("button", { name: "元の大きさ" })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(large).toHaveCount(0)
  await expect(thumbs).toHaveCount(3)
  await expect(area).toHaveValue("表の右端")
  await page.getByRole("button", { name: "画像 2 を外す" }).click()
  await expect(thumbs).toHaveCount(2)
  await expect(page.getByRole("button", { name: "添付＋" })).toBeVisible()
})

test("貼った画像を置き場に置き終えるまでサブミットを押せず、置き終えると画像が答えに入って押せる", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: { title: "画像の相談", questions: [{ title: "配置の問い", question: "どこが崩れていますか" }] },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  let release = () => {}
  const held = new Promise<void>(done => {
    release = done
  })
  await page.route("**/api/assets", async route => {
    await held
    await route.continue()
  })
  await page.getByRole("textbox", { name: "ほかの答え・補足" }).evaluate((el, png) => {
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(atob(png), c => c.charCodeAt(0))], "shot.png", { type: "image/png" }))
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  }, PNG)
  await page.getByRole("button", { name: "次へ" }).click()
  const submit = page.getByRole("button", { name: "サブミット" })
  await expect(submit).toBeDisabled()
  const adding = page.getByText("画像を足しています…")
  await expect(adding).toBeVisible()
  release()
  await expect(submit).toBeEnabled()
  await expect(adding).toHaveCount(0)
  await expect(page.getByText("画像 1 枚")).toBeVisible()
})

test("窓より大きい添付画像は、開くと全体が収まり、押した所が元の大きさで見える。端までスクロールでき、もう一度押すと全体に戻る", async ({
  page,
}) => {
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: { title: "大きい画像の相談", questions: [{ title: "問い", question: "どこが崩れていますか" }] },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "添付＋" }).click()
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="2000"><rect width="3000" height="2000" fill="#9cf"/><rect x="2700" y="1700" width="300" height="300" fill="#c00"/><rect width="300" height="300" fill="#080"/></svg>`
  await (await chooser).setFiles([{ name: "big.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) }])
  await page.getByRole("button", { name: "画像 1 を大きく見る" }).click()
  const large = page.getByRole("dialog", { name: "画像 1 / 1" })
  const image = large.locator("img")
  const frame = image.locator("..")
  const place = async () => {
    const [i, f] = [(await image.boundingBox())!, (await frame.boundingBox())!]
    return {
      left: i.x - f.x,
      top: i.y - f.y,
      right: f.x + f.width - i.x - i.width,
      bottom: f.y + f.height - i.y - i.height,
      w: i.width,
    }
  }
  await expect(large.getByRole("button", { name: "元の大きさ" })).toBeVisible()
  const whole = await place()
  expect(Math.min(whole.left, whole.top, whole.right, whole.bottom)).toBeGreaterThanOrEqual(-1)
  await page.screenshot({ path: "e2e/.results/image-whole.png" })
  // 右下の隅を押すと、右下の端が見える
  const at = (await image.boundingBox())!
  await image.click({ position: { x: at.width - 5, y: at.height - 5 } })
  await expect(large.getByRole("button", { name: "全体を見る" })).toBeVisible()
  await page.screenshot({ path: "e2e/.results/image-original.png" })
  const end = await place()
  expect(end.w).toBe(3000)
  expect(Math.min(end.right, end.bottom)).toBeGreaterThanOrEqual(-1)
  await frame.hover()
  await page.mouse.wheel(-5000, -5000)
  await expect.poll(async () => (await place()).left).toBe(0)
  await expect.poll(async () => (await place()).top).toBe(0)
  await large.getByRole("button", { name: "全体を見る" }).click()
  await expect.poll(place).toEqual(whole)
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

test("画面が狭いとクエスチョンのボタンは次の行へ折り返して両端がそろい、文言の長い言語でも、どの段でも全部が見えて道具の切り替えと重ならない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: {
      title: "狭い所の相談",
      questions: ["一つ目", "二つ目"].map(title => ({
        title,
        question: "どちらに置きますか",
        choices: { pick: "one", options: [{ label: "左" }, { label: "右" }] },
      })),
    },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
  const footer = page.locator("footer")
  // ボタンの行ごとの左端と右端。枠のある物と無い物で高さが違うので、行は縦の真ん中で見分ける
  const rowsOf = (buttons: Locator) =>
    buttons.evaluateAll(all => {
      const rows = new Map<number, { left: number; right: number }>()
      for (const r of all.map(b => b.getBoundingClientRect())) {
        const middle = Math.round((r.top + r.bottom) / 2)
        const row = rows.get(middle) ?? { left: r.left, right: r.right }
        rows.set(middle, { left: Math.min(row.left, r.left), right: Math.max(row.right, r.right) })
      }
      return [...rows.values()]
    })
  const rows = async () => (await rowsOf(footer.getByRole("button"))).length
  // 行どうしの、左端と右端のずれの大きい方
  const uneven = async (buttons: Locator) => {
    const all = await rowsOf(buttons)
    const spread = (values: number[]) => Math.max(...values) - Math.min(...values)
    return Math.max(spread(all.map(r => r.left)), spread(all.map(r => r.right)))
  }
  const allShown = async (names: string[], tool: string) => {
    for (const width of [300, 400, 480, 1280]) {
      await page.setViewportSize({ width, height: 700 })
      await expect(footer.getByRole("button")).toHaveText(names)
      const switcher = page.getByRole("button", { name: tool, exact: true })
      await expect(switcher).toBeVisible()
      for (const button of await footer.getByRole("button").all()) {
        await expect(button).toBeInViewport({ ratio: 1 })
        const s = (await switcher.boundingBox())!
        await expect.poll(async () => (await button.boundingBox())!.x).toBeGreaterThanOrEqual(s.x + s.width)
      }
      await expect.poll(() => uneven(footer.getByRole("button"))).toBeLessThan(1)
      if (width === 300 && names.length === 3) await expect.poll(rows).toBeGreaterThan(1)
      if (width === 1280) await expect.poll(rows).toBe(1)
    }
  }
  const left = page.getByRole("button", { name: "左", exact: true })
  const pickLeft = async () => {
    if ((await left.getAttribute("aria-pressed")) !== "true") await left.click()
    await expect(left).toHaveAttribute("aria-pressed", "true")
  }
  const languages = [
    { close: "答えずに閉じる", back: "戻る", next: "次へ", submit: "サブミット", tool: "選択ツール" },
    { close: "Ohne Antwort schließen", back: "Zurück", next: "Weiter", submit: "Absenden", tool: "Auswahlwerkzeug" },
  ]
  for (const { close, back, next, submit, tool } of languages) {
    if (close !== "答えずに閉じる") {
      const german = { values: { "@matomezu/base:lang": "@matomezu/language-de:de" } }
      expect((await userPerform(page, "@matomezu/base:settings-set", german)).ok).toBe(true)
    }
    await page.goto(stagesUrl([{ book, page: pages[0]! }]))
    await allShown([close, next], tool)
    await page.setViewportSize({ width: 300, height: 700 })
    await pickLeft()
    await footer.getByRole("button", { name: next }).click()
    await allShown([close, back, next], tool)
    await page.setViewportSize({ width: 300, height: 700 })
    await pickLeft()
    await footer.getByRole("button", { name: next }).click()
    await allShown([close, back, submit], tool)
  }

  // 常駐に断らせる。断られたときのボタンも全部見えて、押せる
  await page.route("**/api/perform", async route => {
    const body = route.request().postData() ?? ""
    await route.continue({ postData: body.replace('"outcome":"submitted"', '"outcome":"submitted","sheet":"nope"') })
  })
  await page.setViewportSize({ width: 300, height: 700 })
  await footer.getByRole("button", { name: "Absenden" }).click()
  const again = page.getByRole("button", { name: "Erneut absenden" })
  const toAnswers = page.getByRole("button", { name: "Zurück zu den Antworten" })
  await expect(again).toBeInViewport({ ratio: 1 })
  await expect(toAnswers).toBeInViewport({ ratio: 1 })
  await expect.poll(() => uneven(again.or(toAnswers))).toBeLessThan(1)
  await page.unroute("**/api/perform")
  await again.click()
  await expect(page.getByText("Beantwortet", { exact: true })).toBeVisible()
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
