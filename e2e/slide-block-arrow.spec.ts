// ブロック矢印（スライドの slide-block-arrow）: 根元から先へ引いて置くと引いた向きに回り、置くと選ばれる。
// 選ぶと根元・先の点、上下の辺のつまみ、回すつまみが出る。先の点を動かすと長さと向きが、回すつまみを引くと向きだけが変わる。ダブルクリックで字を書き換える
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { footerMenu, pickFooterMenuTool } from "./helpers/footer-menu"
import { imeCompose } from "./helpers/ime"
import { items, onPaper, paper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

test.use({
  books: [
    testBook("b1", "スライド", [
      testBinder(
        "b1-slides",
        "スライド",
        SLIDE,
        withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), []),
      ),
    ]),
  ],
})

const WIDE_WIDTH = 1280

// 紙の上の点（1280 幅の px）の画面の座標
async function at(page: Page, x: number, y: number) {
  const origin = await onPaper(page, 0, 0)
  const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
  return { x: origin.x + x * z, y: origin.y + y * z }
}

// 矢印の回した角度（度。描くときの transform から読む）
const angleOf = (page: Page) =>
  items(page)
    .first()
    .evaluate(el => {
      const m = new DOMMatrix(getComputedStyle(el).transform)
      return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI)
    })

test("引いて置くと引いた向きに回り、根元・先の点と上下のつまみと回すつまみが出る。先の点で向きを変え、ダブルクリックで字を書き換える", async ({
  page,
}) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "ブロック矢印")
  const from = await at(page, 300, 200)
  const to = await at(page, 600, 500)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator("[data-point]")).toHaveCount(2)
  const input = page.getByRole("textbox", { name: "ブロック矢印", includeHidden: true })
  await expect(input).toHaveCount(0)
  const center = await at(page, 450, 350)
  await page.mouse.dblclick(center.x, center.y)
  await expect(input).toBeFocused()
  await page.keyboard.type("流れ")
  const away = await at(page, 1100, 650)
  await page.mouse.click(away.x, away.y)
  await expect(input).toHaveCount(0)
  await expect(items(page)).toHaveCount(1)
  await expect(items(page).first()).toContainText("流れ")
  expect(await angleOf(page)).toBe(45)

  // 選ぶと根元と先の点、上下の辺のつまみ、回すつまみ
  const mid = await at(page, 450, 350)
  await page.mouse.click(mid.x, mid.y)
  await expect(page.locator("[data-point]")).toHaveCount(2)
  expect(await page.locator("[data-grip]").evaluateAll(gs => gs.map(g => g.getAttribute("data-grip")).sort())).toEqual([
    "bottom",
    "top",
  ])
  await expect(page.locator("[data-rotate]")).toHaveCount(1)

  // 先の点を根元の真下へ動かすと、下向き（90 度）になる
  const tip = (await page.locator('[data-point="1"]').boundingBox())!
  const below = await at(page, 300, 550)
  await page.mouse.move(tip.x + tip.width / 2, tip.y + tip.height / 2)
  await page.mouse.down()
  await page.mouse.move(below.x, below.y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => angleOf(page)).toBe(90)

  // ダブルクリックで字を書き換える
  const body = (await items(page).first().boundingBox())!
  await page.mouse.dblclick(body.x + body.width / 2, body.y + body.height / 2)
  await expect(input).toBeFocused()
  const textBox = (await input.boundingBox())!
  await page.mouse.click(textBox.x + textBox.width * 0.35, textBox.y + textBox.height / 2)
  await expect(input).toBeFocused()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("次へ")
  await page.mouse.click(away.x, away.y)
  await expect(input).toHaveCount(0)
  await expect(items(page).first()).toContainText("次へ")
})

test("字を変換しているまま紙の上を押しても、書いていた字が残る", { tag: "@chromium" }, async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "ブロック矢印")
  const from = await at(page, 300, 200)
  const to = await at(page, 700, 200)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  const mid = await at(page, 500, 200)
  await page.mouse.dblclick(mid.x, mid.y)
  const input = page.getByRole("textbox", { name: "ブロック矢印", includeHidden: true })
  await expect(input).toBeFocused()
  await page.keyboard.insertText("次の")
  await imeCompose(page, "ながれ")
  await expect(input).toHaveText("次のながれ")
  const away = await onPaper(page, 80, 450)
  await page.mouse.click(away.x, away.y)
  await expect(input).toHaveCount(0)
  await expect(items(page).first()).toContainText("次のながれ")
})

test("空の矢印は紙を押しても、編集をやめても残る", async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "ブロック矢印")
  const from = await at(page, 150, 210)
  const to = await at(page, 550, 210)
  const away = await at(page, 950, 400)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  const ghost = page.locator("[data-ghost]").first()
  await expect(ghost).toBeVisible()
  const h = await ghost.evaluate(el => el.clientHeight)
  await page.mouse.up()
  await page.mouse.click(away.x, away.y)
  await expect(items(page)).toHaveCount(1)
  expect(Math.abs(h - 120)).toBeLessThan(2)
  expect(
    await items(page)
      .first()
      .evaluate(el => el.clientHeight),
  ).toBe(h)
  const mid = await at(page, 350, 210)
  await page.mouse.dblclick(mid.x, mid.y)
  const input = page.getByRole("textbox", { name: "ブロック矢印", includeHidden: true })
  await expect(input).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(input).toHaveCount(0)
  await expect(items(page)).toHaveCount(1)
})

test("置いた矢印は上下のつまみで幅16pxまで縮め、320pxを超えて広げられる", async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "ブロック矢印")
  const start = await at(page, 300, 300)
  await page.mouse.click(start.x, start.y)
  const arrow = items(page).first()
  const height = () => arrow.evaluate(el => el.clientHeight)
  await expect.poll(height).toBe(48)
  const bottom = page.locator('[data-grip="bottom"]')
  const dragTo = async (y: number) => {
    const grip = (await bottom.boundingBox())!
    const end = await at(page, 380, y)
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 6 })
    await page.mouse.up()
  }
  await dragTo(325)
  await expect.poll(height).toBe(16)
  await dragTo(510)
  await expect.poll(height).toBeGreaterThan(320)
})

test("Shift を押しながら引いて置くと、15 度ずつの向きにそろう（水平にもなる）", async ({ page }) => {
  await openFirstBook(page)
  const place = async (x: number, y: number) => {
    await pickFooterMenuTool(page, "ブロック矢印")
    const from = await at(page, 300, 200)
    const to = await at(page, x, y)
    await page.mouse.move(from.x, from.y)
    await page.keyboard.down("Shift")
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 6 })
    await page.mouse.up()
    await page.keyboard.up("Shift")
    await expect(items(page)).toHaveCount(1)
  }
  await place(700, 230) // ほぼ真横へ
  expect(await angleOf(page)).toBe(0)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(items(page)).toHaveCount(0)
  await place(600, 360) // 28 度へ
  expect(await angleOf(page)).toBe(30)
})

test("回すつまみを引くと、長さと太さは変わらずに向きだけが変わる。取り消し 1 回で戻り、そのあと先の点を引いても根元はずれない", async ({
  page,
}) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "ブロック矢印")
  const from = await at(page, 400, 350)
  const to = await at(page, 700, 350)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  await expect(items(page)).toHaveCount(1)
  const size = () =>
    items(page)
      .first()
      .evaluate(el => ({ w: el.clientWidth, h: el.clientHeight }))
  const middle = async (selector: string) => {
    const b = (await page.locator(selector).boundingBox())!
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  const drag = async (selector: string, x: number, y: number) => {
    const grip = await middle(selector)
    const end = await at(page, x, y)
    await page.mouse.move(grip.x, grip.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 6 })
    await page.mouse.up()
  }
  const before = await size()
  expect(await angleOf(page)).toBe(0)

  // 真ん中（550, 350）のほぼ真下へ、Shift を押しながら引く
  await page.keyboard.down("Shift")
  await drag("[data-rotate]", 620, 620)
  await page.keyboard.up("Shift")
  await expect.poll(async () => (await angleOf(page)) % 15).toBe(0)
  const turned = await angleOf(page)
  expect(turned).toBeGreaterThan(45)
  expect(await size()).toEqual(before)

  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => angleOf(page)).toBe(0)
  expect(await size()).toEqual(before)

  await drag("[data-rotate]", 620, 620)
  await expect.poll(() => angleOf(page)).toBeGreaterThan(45)
  const base = await middle('[data-point="0"]')
  await drag('[data-point="1"]', 900, 400)
  await expect.poll(() => angleOf(page)).toBeLessThan(45)
  const kept = await middle('[data-point="0"]')
  expect(Math.hypot(kept.x - base.x, kept.y - base.y)).toBeLessThan(2)
})

test("斜めに引いて置いた矢印は、ミニマップでも同じ向きに描かれる", async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "ブロック矢印")
  const from = await at(page, 300, 100)
  const to = await at(page, 800, 600)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  await expect(items(page)).toHaveCount(1)
  await footerMenu(page)
  const arrow = page.locator("[data-minimap=footer-menu] polygon")
  await expect(arrow).toHaveCount(1)
  // 絵は紙の座標で描く。45 度に置いた矢印は、横と縦の広がりが同じになる（水平のままなら横に長い）
  const box = await arrow.evaluate(el => {
    const { width, height } = (el as SVGPolygonElement).getBBox()
    return { width, height }
  })
  expect(box.width).toBeGreaterThan(450)
  expect(Math.abs(box.width - box.height)).toBeLessThan(10)
})
