// ツリーのページ（@matomezu/tree）: 道具の組は編集とハンド。編集の間はホイールでも紙のドラッグでも紙をずらさず（ミニマップを押すとハンドに替わる）、ハンドで紙をずらして見る
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiWrite } from "./helpers/ai"
import { afterFrames } from "./helpers/frames"
import { imeCompose } from "./helpers/ime"
import { newBook } from "./helpers/new-book"
import { paper, settled } from "./helpers/paper"
import { selectText } from "./helpers/rich"
import { openFirstBook } from "./helpers/url"

// ブックを作り、根だけのツリーのページを作る（grow は木の向きのボタンの名前。無ければ既定の向き）
async function treeBook(page: Page, grow?: string) {
  await openFirstBook(page)
  const add = await newBook(page, "木", "ツリー")
  if (grow) await add.getByRole("radio", { name: grow }).check({ force: true })
  await add.getByLabel("根のキャプション").fill("根")
  await add.getByRole("button", { name: "作成" }).click()
  await expect(paper(page)).toBeVisible()
}

const paperAt = async (page: Page) => (await paper(page).boundingBox())!

test("ツリーの道具は編集とハンド。編集の間は、ホイールでも紙のドラッグでも紙が動かず、ハンドにすると動く", async ({
  page,
}) => {
  await treeBook(page)
  const tool = page.getByRole("button", { name: "編集ツール" })
  await expect(tool).toBeVisible()
  await settled(page)
  const before = await paperAt(page)
  const stage = (await page.getByRole("region", { name: "ステージ" }).boundingBox())!
  const x = stage.x + stage.width / 2
  const y = stage.y + stage.height / 2
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, 200)
  await page.mouse.down()
  await page.mouse.move(x, y - 80, { steps: 5 })
  await page.mouse.up()
  await afterFrames(page)
  expect((await paperAt(page)).y).toBe(before.y)
  await tool.click()
  await expect(page.getByRole("button", { name: "ハンドツール" })).toBeVisible()
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, 200)
  await expect.poll(async () => (await paperAt(page)).y).toBeLessThan(before.y)
})

test("編集の間にフッタメニューのミニマップを押すと、ハンドの道具に替わり、そのままドラッグで紙が動く", async ({
  page,
}) => {
  await treeBook(page)
  const trigger = page.locator('[data-book-name] button[aria-haspopup="menu"]').first()
  const seen = page.locator("[data-minimap=footer-menu] [data-minimap-seen]")
  // 四角をつかんで dy だけ縦にドラッグする
  const drag = async (dy: number) => {
    await trigger.hover()
    await seen.hover() // 上がり終えるまで待つ
    const box = (await seen.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + dy, { steps: 5 })
    await page.mouse.up()
  }
  await settled(page)
  await drag(15)
  await expect(page.getByRole("button", { name: "ハンドツール" })).toBeVisible()
  await settled(page) // ハンドの倍率（100%）になるまで
  const before = await paperAt(page)
  // 前のドラッグで下の端まで見ているので、戻す向きに動かす
  await drag(-15)
  await expect.poll(async () => (await paperAt(page)).y).toBeGreaterThan(before.y + 20)
})

test("編集の道具の間は、選んでいる節がステージの真ん中に来る。ハンドで紙をずらしても、編集に戻すと真ん中に戻る", async ({
  page,
}) => {
  await treeBook(page, "中央")
  const root = page.locator('[data-root="true"]')
  const stage = page.getByRole("region", { name: "ステージ" })
  const offset = async () => {
    const r = (await root.boundingBox())!
    const s = (await stage.boundingBox())!
    return { x: r.x + r.width / 2 - (s.x + s.width / 2), y: r.y + r.height / 2 - (s.y + s.height / 2) }
  }
  await expect(root).toHaveAttribute("data-selected", "true")
  await expect.poll(async () => Math.abs((await offset()).x) + Math.abs((await offset()).y)).toBeLessThan(2)
  await page.getByRole("button", { name: "編集ツール" }).click()
  const s = (await stage.boundingBox())!
  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
  await page.mouse.wheel(0, 150)
  await expect.poll(async () => Math.abs((await offset()).y)).toBeGreaterThan(20)
  await page.getByRole("button", { name: "ハンドツール" }).click()
  await expect.poll(async () => Math.abs((await offset()).x) + Math.abs((await offset()).y)).toBeLessThan(2)
})

test("＋で子を足してその場で書き、Enter で確定する。書いている間は字に合わせて節が広がり、確定したら矢印キーで根へ戻れる", async ({
  page,
}) => {
  await treeBook(page)
  const paperEl = paper(page)
  await paperEl.getByRole("button", { name: "子を足す" }).click()
  const input = paperEl.getByRole("textbox", { name: "キャプション" })
  await expect(input).toBeFocused()
  const before = (await input.boundingBox())!.width
  await page.keyboard.type("とても長いキャプションの子")
  await expect.poll(async () => (await input.boundingBox())!.width).toBeGreaterThan(before)
  // 書いている節の字は描かない（入力Formの地が透ける下線の形でも、字がダブらない）
  await expect(paperEl.locator('[data-node][data-selected="true"]')).toHaveText("")
  await page.keyboard.press("Enter")
  await expect(input).toHaveCount(0)
  const child = paperEl.locator('[data-node]:not([data-root="true"])')
  await expect(child).toHaveText("とても長いキャプションの子")
  await expect(child).toHaveAttribute("data-selected", "true")
  await page.keyboard.press("ArrowUp")
  await expect(paperEl.locator('[data-root="true"]')).toHaveAttribute("data-selected", "true")
})

test("キャプションは普通の太さ。＋で足した節は空から書き始め、入力Formのすぐ上のボックスで太字と色を付けられる（押しても編集は続く）", async ({
  page,
}) => {
  await treeBook(page)
  const paperEl = paper(page)
  await expect(paperEl.locator('[data-root="true"]')).toHaveCSS("font-weight", "400")
  await paperEl.getByRole("button", { name: "子を足す" }).click()
  const input = paperEl.getByRole("textbox", { name: "キャプション" })
  await expect(input).toHaveText("")
  await page.keyboard.type("大事")
  await selectText(input, 0, 2)
  const bar = page.getByRole("toolbar", { name: "文字の装飾" })
  await bar.getByRole("button", { name: "太字" }).click()
  // 記号は見せず、太字で描く
  await expect(input).toHaveText("大事")
  await expect(input.locator("[data-bold]")).toHaveText("大事")
  const box = (await bar.boundingBox())!
  const field = (await input.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(field.y)
  await bar.getByRole("button", { name: "エラー" }).click()
  await expect(input.locator('[data-bold][data-color="@matomezu/base:error"]')).toHaveText("大事")
  await expect(input).toBeFocused()
  await page.keyboard.press("Enter")
  const span = paperEl.locator('[data-node]:not([data-root="true"]) span').first()
  await expect(span).toHaveText("大事")
  await expect(span).toHaveCSS("font-weight", "700")
  await expect(span).toHaveCSS("color", "rgb(220, 38, 38)")
})

test("節をドラッグして、ほかの節の子にも、兄弟の間にも付け替えられる。写しがポインタに付き、落とす先に印が出る", async ({
  page,
}) => {
  await treeBook(page)
  const paperEl = paper(page)
  for (const caption of ["子 A", "子 B"]) {
    await page.keyboard.press("Home")
    await page.keyboard.press("Tab")
    await page.keyboard.type(caption)
    await page.keyboard.press("Enter")
  }
  const node = (caption: string) => paperEl.locator("[data-node]", { hasText: caption })
  const center = async (caption: string) => {
    const b = (await node(caption).boundingBox())!
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }
  }
  await settled(page)
  // 子 B を子 A の真ん中へ: 子 A の子になる（動かし始めると倍率が変わるので、止まってから落とす先を測る）
  const from = await center("子 B")
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x - 20, from.y + 10, { steps: 3 })
  await settled(page)
  const to = await center("子 A")
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await expect(node("子 A")).toHaveAttribute("data-drop", "true")
  await expect(node("子 B").first()).toHaveAttribute("data-dragging", "true")
  await page.mouse.up()
  await expect(paperEl.locator("[data-dragging=true]")).toHaveCount(0)
  await settled(page)
  const a = await center("子 A")
  const b = await center("子 B")
  expect(b.y).toBeGreaterThan(a.b.y + a.b.height) // 一段下
  await settled(page)
  // 子 B を子 A の左の端へ: 子 A の前の兄弟になる
  await page.mouse.move(b.x, b.y)
  await page.mouse.down()
  await page.mouse.move(b.x + 10, b.y - 10, { steps: 3 })
  await settled(page)
  const a1 = await center("子 A")
  await page.mouse.move(a1.b.x + 2, a1.y, { steps: 5 })
  await expect(paperEl.locator("[data-drop-line]")).toHaveCount(1)
  await page.mouse.up()
  await settled(page)
  const a2 = await center("子 A")
  const b2 = await center("子 B")
  expect(Math.abs(b2.y - a2.y)).toBeLessThan(2) // 同じ段
  expect(b2.x).toBeLessThan(a2.x) // 前
})

test("節のドラッグの間は 100% に戻り、ステージの端へ寄せると紙がずれる。落とすと編集の倍率に戻る", async ({ page }) => {
  await treeBook(page)
  const paperEl = paper(page)
  await page.keyboard.press("Tab")
  await page.keyboard.type("子")
  await page.keyboard.press("Enter")
  await settled(page)
  const zoomed = await paperAt(page)
  const child = (await paperEl.locator("[data-node]", { hasText: "子" }).first().boundingBox())!
  const stage = (await page.getByRole("region", { name: "ステージ" }).boundingBox())!
  await page.mouse.move(child.x + child.width / 2, child.y + child.height / 2)
  await page.mouse.down()
  await page.mouse.move(child.x + child.width / 2 + 10, child.y + child.height / 2 + 10, { steps: 3 })
  await expect.poll(async () => (await paperAt(page)).width).toBeLessThan(zoomed.width - 10) // 100% へ
  await settled(page)
  const before = await paperAt(page)
  // 紙が上にはみ出していれば上の端へ（紙は下へずれる）、でなければ下の端へ（紙は上へずれる）
  const up = before.y < stage.y
  await page.mouse.move(stage.x + stage.width / 2, up ? stage.y + 2 : stage.y + stage.height - 2, { steps: 5 })
  await expect.poll(async () => ((await paperAt(page)).y - before.y) * (up ? 1 : -1)).toBeGreaterThan(20)
  await page.mouse.up()
  await expect.poll(async () => Math.round((await paperAt(page)).width)).toBe(Math.round(zoomed.width))
})

test("節の右クリックのメニューで、節を切り取って、ほかの節の子に貼れる。貼った節が選ばれる", async ({ page }) => {
  await treeBook(page)
  const paperEl = paper(page)
  const menuItem = (name: string) => page.getByRole("menu").getByRole("menuitem", { name: new RegExp(`^${name}`) })
  for (const caption of ["甲", "乙"]) {
    await paperEl.locator('[data-root="true"]').click()
    await paperEl.getByRole("button", { name: "子を足す" }).first().click()
    await page.keyboard.type(caption)
    await page.keyboard.press("Enter")
  }
  const node = (caption: string) => paperEl.locator("[data-node]", { hasText: caption })
  await node("甲").click({ button: "right" })
  await menuItem("切り取り").click()
  await expect(node("甲")).toHaveCount(0)
  await node("乙").click({ button: "right" })
  await menuItem("貼り付け").click()
  await expect(node("甲")).toHaveCount(1)
  await expect(node("甲")).toHaveAttribute("data-selected", "true")
})

test("節のメニューの「節の色」で、節のすぐ下に色のスタンドが出て、拡大縮小しても節に付いてくる。代表色を押すと塗って閉じる", async ({
  page,
}) => {
  await treeBook(page)
  const paperEl = paper(page)
  const rootEl = paperEl.locator('[data-root="true"]')
  await rootEl.click({ button: "right" })
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: /^節の色/ })
    .click()
  const stand = page.getByRole("group", { name: "節の色" })
  await expect(stand).toBeVisible()
  // 節のすぐ下に、左端をそろえて立つ
  const below = async () => {
    const n = (await rootEl.boundingBox())!
    const s = (await stand.boundingBox())!
    return { gap: s.y - (n.y + n.height), left: s.x - n.x }
  }
  await expect.poll(async () => (await below()).gap).toBeGreaterThan(0)
  await expect.poll(async () => (await below()).gap).toBeLessThan(20)
  // 拡大縮小しても、節に付いてくる（スタンドの大きさは変わらない）
  const width = (await stand.boundingBox())!.width
  const n = (await rootEl.boundingBox())!
  await page.mouse.move(n.x + n.width / 2, n.y + n.height / 2)
  await page.keyboard.down("ControlOrMeta")
  await page.mouse.wheel(0, -300)
  await page.keyboard.up("ControlOrMeta")
  await expect.poll(async () => Math.abs((await rootEl.boundingBox())!.width - n.width)).toBeGreaterThan(5)
  await expect.poll(async () => Math.abs((await below()).left)).toBeLessThan(2)
  await expect.poll(async () => (await below()).gap).toBeLessThan(20)
  expect((await stand.boundingBox())!.width).toBeCloseTo(width, 0)
  const before = await rootEl.evaluate(el => getComputedStyle(el).backgroundColor)
  await stand.getByRole("button", { name: "テーマの色 2" }).click()
  await expect(stand).toHaveCount(0)
  await expect.poll(() => rootEl.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(before)
})

test("節の色の「好きな色」のテキストForm に打って、そのままスタンドの外を押すと、打った色で塗って閉じる。打たなければ、テキストForm に焦点があっても塗らない", async ({
  page,
}) => {
  await treeBook(page)
  const rootEl = paper(page).locator('[data-root="true"]')
  const fill = () => rootEl.evaluate(el => getComputedStyle(el).backgroundColor)
  const stand = page.getByRole("group", { name: "節の色" })
  const openMenu = async () => {
    await rootEl.click({ button: "right" })
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: /^節の色/ })
      .click()
  }
  const openText = async () => {
    await openMenu()
    await stand.getByRole("button", { name: "好きな色" }).click()
    await stand.getByRole("textbox").click()
  }
  const pressOutside = async () => {
    const p = await paperAt(page)
    await page.mouse.click(p.x + 10, p.y + 10)
    await expect(stand).toHaveCount(0)
  }
  await openText()
  await stand.getByRole("textbox").fill("#ff0000")
  await pressOutside()
  await expect.poll(fill).toBe("rgb(255, 0, 0)")
  await openMenu()
  await stand.getByRole("button", { name: "テーマの色 2" }).click()
  await openText()
  await pressOutside()
  await openMenu()
  await expect(stand.getByRole("button", { name: "テーマの色 2" })).toHaveAttribute("aria-pressed", "true")
})

test("節をその場で書いている間は、AI がその節を変えると断られ（being-edited）、確定すると変えられる", async ({
  page,
}) => {
  const ai = await joinedAiAuth()
  await treeBook(page)
  const paperEl = paper(page)
  await paperEl.getByRole("button", { name: "子を足す" }).click()
  await expect(paperEl.getByRole("textbox", { name: "キャプション" })).toBeFocused()
  await page.keyboard.type("子")
  const child = paperEl.locator('[data-node]:not([data-root="true"])')
  const node = (await child.getAttribute("data-node"))!
  const { page: shown } = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as { page: string }
  const rename = async () =>
    aiWrite(page, { action: "@matomezu/tree:node-update", args: { node, caption: "AI" }, on: { page: shown } }, ai)
  await expect.poll(async () => (await rename()).reason).toBe("being-edited")
  await page.keyboard.press("Enter")
  await expect.poll(async () => (await rename()).ok).toBe(true)
  await expect(child).toHaveText("AI")
})

test("日本語の変換中（確定する前）の字にも、入力の枠が合わせて広がる", { tag: "@chromium" }, async ({ page }) => {
  await treeBook(page)
  const paperEl = paper(page)
  await paperEl.getByRole("button", { name: "子を足す" }).click()
  const input = paperEl.getByRole("textbox", { name: "キャプション" })
  await expect(input).toBeFocused()
  const before = (await input.boundingBox())!.width
  await imeCompose(page, "とても長いキャプションの子")
  await expect.poll(async () => (await input.boundingBox())!.width).toBeGreaterThan(before)
})
