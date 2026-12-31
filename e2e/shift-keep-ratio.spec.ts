// 角のつまみを Shift を押しながら引くと、元の縦横の比を保つ（絵のシェイプのピクトの角と、縦横を自由に変えられる形の角。スライドと、紙のビュー）
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, type Locator, type Page, test } from "./fixtures"
import { aiView, aiWrite } from "./helpers/ai"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { items, paper } from "./helpers/paper"
import { bookScreenUrl, openFirstBook } from "./helpers/url"

const corner = (page: Page, at: string) => page.locator(`[data-grip="${at}"][data-figure]`)

// ピクトの大きさ（左上と右下のつまみの間）
async function span(page: Page) {
  const a = (await corner(page, "top-left").boundingBox())!
  const b = (await corner(page, "bottom-right").boundingBox())!
  return { w: b.x - a.x, h: b.y - a.y }
}

// 右下のピクトの角を、横に 10・縦に 60 だけ引く。shift は Shift を押すとき・離すとき
async function pull(page: Page, shift: "none" | "before" | "during" | "up-first") {
  const g = (await corner(page, "bottom-right").boundingBox())!
  const at = { x: g.x + g.width / 2, y: g.y + g.height / 2 }
  await page.mouse.move(at.x, at.y)
  if (shift === "before") await page.keyboard.down("Shift")
  await page.mouse.down()
  await page.mouse.move(at.x + 5, at.y + 30, { steps: 3 })
  if (shift === "during" || shift === "up-first") await page.keyboard.down("Shift")
  await page.mouse.move(at.x + 10, at.y + 60, { steps: 3 })
  // 離す前に見えている大きさ
  const seen = await span(page)
  if (shift === "up-first") await page.keyboard.up("Shift")
  await page.mouse.up()
  if (shift !== "none") await page.keyboard.up("Shift")
  return seen
}

async function checkPulls(page: Page) {
  await expect(corner(page, "bottom-right")).toBeVisible()
  const first = await span(page)
  for (const shift of ["before", "during", "up-first"] as const) {
    const was = await span(page)
    const seen = await pull(page, shift)
    expect(seen.h, shift).toBeGreaterThan(was.h + 30)
    expect(Math.abs(seen.w / seen.h - first.w / first.h), shift).toBeLessThan(0.03)
    // 離したあとも、見えていた大きさのまま
    await expect.poll(async () => Math.abs((await span(page)).h - seen.h), shift).toBeLessThan(2)
    expect(Math.abs((await span(page)).w - seen.w), shift).toBeLessThan(2)
  }
  // 押していなければ、縦と横は別々に変わる
  const was = await span(page)
  const seen = await pull(page, "none")
  expect(Math.abs(seen.w / seen.h - was.w / was.h)).toBeGreaterThan(0.05)
}

// 形 shape の右下の角を、Shift を押しながら縦に大きく引く
async function checkCorner(page: Page, shape: Locator) {
  const was = (await shape.boundingBox())!
  const g = (await page.locator('[data-grip="bottom-right"]').boundingBox())!
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
  await page.mouse.down()
  await page.keyboard.down("Shift")
  await page.mouse.move(g.x + g.width / 2 + 5, g.y + g.height / 2 + 60, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up("Shift")
  await expect.poll(async () => (await shape.boundingBox())!.height).toBeGreaterThan(was.height + 40)
  const now = (await shape.boundingBox())!
  expect(Math.abs(now.width / now.height - was.width / was.height)).toBeLessThan(0.05)
}

test.describe("スライド", () => {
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
  test("スライドの絵の角を Shift を押しながら引くと、元の縦横の比のまま変わる", async ({ page }) => {
    await page.goto(bookScreenUrl("b1", "p1"))
    const placed = await aiWrite(page, {
      action: "@matomezu/slide:slide-place",
      args: { item: "@matomezu/art:shape-person", at: { x: 300, y: 100 }, props: { caption: "利用者" } },
      on: { page: "p1" },
    })
    expect(placed, JSON.stringify(placed)).toMatchObject({ ok: true })
    await items(page).first().click()
    await checkPulls(page)
  })

  for (const [name, item, props] of [
    ["だ円", "slide-ellipse", { fill: "#f6c177" }],
    ["長方形", "slide-rectangle", { fill: "#f6c177" }],
    ["模様", "slide-pattern", {}],
  ] as const)
    test(`スライドの${name}の角を Shift を押しながら引くと、元の縦横の比のまま変わる`, async ({ page }) => {
      await page.goto(bookScreenUrl("b1", "p1"))
      const placed = await aiWrite(page, {
        action: "@matomezu/slide:slide-place",
        args: { item: `@matomezu/slide:${item}`, at: { x: 300, y: 100 }, w: 200, h: 100, props },
        on: { page: "p1" },
      })
      expect(placed, JSON.stringify(placed)).toMatchObject({ ok: true })
      const shape = items(page).first()
      await shape.click()
      await checkCorner(page, shape)
    })
})

test("図面の絵の角を Shift を押しながら引くと、元の縦横の比のまま変わる", async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "形")
  const panel = page.getByRole("toolbar", { name: "ツール" }).getByRole("group", { name: "形" })
  await panel.getByRole("button", { name: "スティックマン" }).click()
  const p = (await paper(page).boundingBox())!
  await page.mouse.click(p.x + 200, p.y + 100)
  const add = page.getByRole("dialog", { name: "絵の追加" })
  await add.getByLabel("キャプション").fill("利用者")
  await add.getByRole("button", { name: "追加" }).click()
  await expect(items(page).first()).toBeVisible()
  await checkPulls(page)
})

test("図面のリストの角を Shift を押しながら引くと、元の縦横の比のまま変わる", async ({ page }) => {
  await openFirstBook(page)
  const { page: shown } = (await aiView(page)) as { page: string }
  const placed = await aiWrite(page, {
    action: "@matomezu/paper:item-place",
    args: { item: "@matomezu/list:shape-list", at: { x: 100, y: 100 }, w: 300, h: 150 },
    on: { page: shown },
  })
  expect(placed, JSON.stringify(placed)).toMatchObject({ ok: true })
  const list = page.locator(`[data-item="${(placed.result as { item: string }).item}"]`)
  await list.click()
  await checkCorner(page, list)
})
