// 描画シェイプの重なり順（右クリックのメニューとキー）・複数選択・揃える・線の端点
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { aiWrite, fullIds, userPerform } from "./helpers/ai"
import { items, onPaper, paper } from "./helpers/paper"
import { splitWith } from "./helpers/split"
import { bookScreenUrl, openFirstBook } from "./helpers/url"

const ellipse = (id: string, x: number) => ({
  id,
  x,
  y: 200,
  item: "@matomezu/slide:slide-ellipse",
  w: 300,
  h: 200,
  props: { fill: "#f6c177", stroke: "#286983", width: 3 },
})

test.use({
  books: [
    testBook("b1", "スライド", [
      testBinder(
        "b1-slides",
        "スライド",
        SLIDE,
        withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
          ellipse("e1", 100),
          ellipse("e2", 400),
          ellipse("e3", 700),
        ]),
      ),
    ]),
  ],
})

const WIDE_WIDTH = 1280
const SPANISH = "@matomezu/language-es:es"

// 紙の上の点（1280 幅の px）の画面の座標
async function at(page: Page, x: number, y: number) {
  const origin = await onPaper(page, 0, 0)
  const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
  return { x: origin.x + x * z, y: origin.y + y * z, z }
}

const order = (page: Page) => items(page).evaluateAll(els => els.map(e => e.getAttribute("data-item")))

test("右クリックのメニューで重なり順を変えられ、選んだ物を消すのもここから", async ({ page }) => {
  await openFirstBook(page)
  await expect.poll(() => order(page)).toEqual(["e1", "e2", "e3"])
  const p = await at(page, 130, 300)
  await page.mouse.click(p.x, p.y, { button: "right" })
  await page.getByRole("menuitem", { name: "最前面へ" }).click()
  await expect.poll(() => order(page)).toEqual(["e2", "e3", "e1"])
  await page.mouse.click(p.x, p.y, { button: "right" })
  await page.getByRole("menuitem", { name: "削除" }).click()
  await expect.poll(() => order(page)).toEqual(["e2", "e3"])
})

test("キーで重なり順を変えられ、元に戻せる", async ({ page }) => {
  await openFirstBook(page)
  const p = await at(page, 130, 300)
  await page.mouse.click(p.x, p.y)
  await page.keyboard.press("ControlOrMeta+Alt+]")
  await expect.poll(() => order(page)).toEqual(["e2", "e1", "e3"])
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => order(page)).toEqual(["e1", "e2", "e3"])
})

const topOf = async (page: Page, id: string) => (await page.locator(`[data-item="${id}"]`).boundingBox())!.y

test("ドラッグ枠と Ctrl+クリック（Mac は Command）で複数を選び、全体の枠の縁やアイテムで一緒に動かし、重なり順も全部に効き（元に戻すは 1 回）、Delete で全部消せる", async ({
  page,
}) => {
  await openFirstBook(page)
  const from = await at(page, 50, 150)
  const to = await at(page, 650, 450)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator("[data-group-edge]")).toHaveCount(4)
  await expect(page.locator("[data-grip]")).toHaveCount(0) // 大きさ・回すつまみは出ない
  await expect(page.locator("[data-bar]")).toBeVisible()
  const before = [await topOf(page, "e1"), await topOf(page, "e2"), await topOf(page, "e3")]
  const grab = await at(page, 150, 300)
  await page.mouse.move(grab.x, grab.y)
  await page.mouse.down()
  await page.mouse.move(grab.x, grab.y + 60 * grab.z, { steps: 6 })
  await page.mouse.up()
  expect((await topOf(page, "e1")) - before[0]!).toBeGreaterThan(30)
  expect((await topOf(page, "e2")) - before[1]!).toBeGreaterThan(30)
  expect(await topOf(page, "e3")).toBeCloseTo(before[2]!, 0)
  await page.keyboard.press("ControlOrMeta+z") // 2 つとも、1 回で戻る
  await expect.poll(async () => [await topOf(page, "e1"), await topOf(page, "e2")]).toEqual([before[0], before[1]])
  // 全体の枠の縁をつかんでも、選んだ物が一緒に動く
  const edge = (await page.locator('[data-group-edge="top"]').boundingBox())!
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2)
  await page.mouse.down()
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2 + 60 * grab.z, { steps: 6 })
  await page.mouse.up()
  expect((await topOf(page, "e1")) - before[0]!).toBeGreaterThan(30)
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(async () => [await topOf(page, "e1"), await topOf(page, "e2")]).toEqual([before[0], before[1]])
  // 重なり順は選んだ物どうしの前後を保って全部に効き、元に戻すは 1 回
  await page.keyboard.press("ControlOrMeta+Alt+Shift+]")
  await expect.poll(() => order(page)).toEqual(["e3", "e1", "e2"])
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => order(page)).toEqual(["e1", "e2", "e3"])
  // 複数を選んでいて、動かさずに離すと、押した物だけを選ぶ
  const only = await at(page, 130, 300)
  await page.mouse.click(only.x, only.y)
  await expect(page.locator("[data-group-edge]")).toHaveCount(0)
  await expect(page.locator("[data-grip]")).toHaveCount(8)
  // Shift+クリックでも、Ctrl+クリック（Mac は Command）でも、足す・外す
  const third = await at(page, 850, 300)
  await page.keyboard.down("Shift")
  await page.mouse.click(third.x, third.y)
  await expect(page.locator("[data-group-edge]")).toHaveCount(4)
  await page.mouse.click(third.x, third.y)
  await page.keyboard.up("Shift")
  await expect(page.locator("[data-group-edge]")).toHaveCount(0)
  await page.keyboard.down("ControlOrMeta")
  await page.mouse.click(third.x, third.y)
  await page.keyboard.up("ControlOrMeta")
  await expect(page.locator("[data-group-edge]")).toHaveCount(4)
  await page.keyboard.down("ControlOrMeta")
  await page.mouse.click(only.x, only.y)
  await page.keyboard.up("ControlOrMeta")
  await page.keyboard.press("Delete")
  await expect.poll(() => order(page)).toEqual(["e1", "e2"]) // e1 を足して外したので、選んでいた e3 だけが消える
})

test.describe("線の端点", () => {
  const line = (id: string, item: string, props: object) => ({
    id,
    x: 200,
    y: 200,
    item,
    w: 300,
    h: 150,
    props,
  })
  test.use({
    books: [
      testBook("b1", "スライド", [
        testBinder(
          "b1-slides",
          "スライド",
          SLIDE,
          withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
            line("l1", "@matomezu/slide:slide-line", { width: 4, color: "#286983" }),
            {
              ...line("f1", "@matomezu/slide:slide-free-line", {
                points: [
                  { x: 0, y: 1 },
                  { x: 0.5, y: 0 },
                  { x: 1, y: 1 },
                ],
                width: 4,
              }),
              x: 700,
            },
          ]),
        ),
      ]),
    ],
  })

  async function drag(page: Page, handle: string, to: [number, number], shift = false) {
    const h = (await page.locator(handle).boundingBox())!
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    if (shift) await page.keyboard.down("Shift")
    await page.mouse.down()
    await page.mouse.move(h.x + h.width / 2 + to[0] * z, h.y + h.height / 2 + to[1] * z, { steps: 6 })
    await page.mouse.up()
    if (shift) await page.keyboard.up("Shift")
  }

  test("直線は両端、自由な線は全部の点に丸いつまみが出て、ドラッグで点を動かせる。元に戻すは 1 回", async ({
    page,
  }) => {
    await openFirstBook(page)
    const p = await at(page, 300, 275)
    await page.mouse.click(p.x, p.y)
    await expect(page.locator("[data-point]")).toHaveCount(2)
    await expect(page.locator("[data-grip]")).toHaveCount(0) // 枠の大きさのつまみは出ない
    const before = (await page.locator('[data-item="l1"]').boundingBox())!
    await drag(page, '[data-point="1"]', [100, 120])
    const after = (await page.locator('[data-item="l1"]').boundingBox())!
    expect(after.width).toBeGreaterThan(before.width + 30)
    expect(after.height).toBeGreaterThan(before.height + 30)
    await page.keyboard.press("ControlOrMeta+z")
    await expect
      .poll(async () => Math.round((await page.locator('[data-item="l1"]').boundingBox())!.width))
      .toBe(Math.round(before.width))
    const f = await at(page, 850, 275)
    await page.mouse.click(f.x, f.y)
    await expect(page.locator("[data-point]")).toHaveCount(3)
    await expect(page.locator("[data-grip]")).toHaveCount(0)
    const free = (await page.locator('[data-item="f1"]').boundingBox())!
    await drag(page, '[data-point="1"]', [0, -90]) // 真ん中の点を上へ
    const grown = (await page.locator('[data-item="f1"]').boundingBox())!
    expect(grown.height).toBeGreaterThan(free.height + 40)
    expect(Math.abs(grown.y + grown.height - (free.y + free.height))).toBeLessThan(2) // 下の端の点は動かない
  })

  test("Shift を押して動かすと、となりの点から 15 度ずつの向きに丸まる（水平にもなる）", async ({ page }) => {
    await openFirstBook(page)
    const p = await at(page, 300, 275)
    await page.mouse.click(p.x, p.y)
    await drag(page, '[data-point="1"]', [200, -140], true) // 始めの点からほぼ真横へ
    const box = (await page.locator('[data-item="l1"]').boundingBox())!
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    expect(box.height / z).toBeLessThan(12) // 水平なので、枠の高さは下限
  })
})

const leftOf = async (page: Page, id: string) => (await page.locator(`[data-item="${id}"]`).boundingBox())!.x
test("複数を選んだバーは全体の右の端にそろえて立ち、「揃える」から左揃えを押すと全部の左がそろい（元に戻すは 1 回）、等間隔は 3 つ以上で押せ、揃える先を紙にすると紙に揃う", async ({
  page,
}) => {
  await openFirstBook(page)
  const before = await Promise.all(["e1", "e2", "e3"].map(id => leftOf(page, id)))
  const from = await at(page, 50, 150)
  const to = await at(page, 1250, 450)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  const bar = page.locator("[data-bar]")
  // バーは、選んだ物の全体の右の端にそろえて立つ
  const last = (await page.locator('[data-item="e3"]').boundingBox())!
  const b = (await bar.boundingBox())!
  expect(Math.abs(b.x + b.width - (last.x + last.width))).toBeLessThan(3)
  await bar.getByRole("button", { name: "揃える" }).click()
  await expect(page.getByRole("menuitem", { name: "横に等間隔" })).toBeEnabled()
  await page.getByRole("menuitem", { name: "左揃え" }).click()
  await expect(page.getByRole("menu", { name: "揃える" })).toHaveCount(0)
  await expect.poll(() => Promise.all(["e2", "e3"].map(id => leftOf(page, id)))).toEqual([before[0], before[0]])
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => Promise.all(["e1", "e2", "e3"].map(id => leftOf(page, id)))).toEqual(before)
  // 揃える先を紙にすると紙の左に揃い、閉じて開き直しても紙のまま
  const paperLeft = (await paper(page).boundingBox())!.x
  await bar.getByRole("button", { name: "揃える" }).click()
  await page.getByRole("group", { name: "揃える先" }).getByRole("button", { name: "紙" }).click()
  await page.getByRole("menuitem", { name: "左揃え" }).click()
  await expect.poll(async () => Math.round((await leftOf(page, "e1")) - paperLeft)).toBe(0)
  await bar.getByRole("button", { name: "揃える" }).click()
  await expect(page.getByRole("group", { name: "揃える先" }).getByRole("button", { name: "紙" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
})

test("「揃える」のパネルは、分けて狭くなったステージでも長い訳でも、ステージの中に収まり、ボタンの名前は隣と重ならない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1024, height: 768 })
  await openFirstBook(page)
  await splitWith(page, "スライド")
  expect(
    (await userPerform(page, "@matomezu/base:settings-set", { values: { "@matomezu/base:lang": SPANISH } })).ok,
  ).toBe(true)
  // 言語を変えると窓を読み直し、選択が外れるので、スペイン語の画面になってから形を選ぶ
  const stage = page.getByRole("region", { name: "Escenario" }).first()
  await expect(stage).toBeVisible()
  const right = (await stage.boundingBox())!.x + (await stage.boundingBox())!.width
  // 左のステージの形を 2 つ選ぶ（バーは右の形の右の端にそろい、パネルをそのまま開くとステージの外へ出る）
  await stage.locator('[data-item="e1"]').click()
  await stage.locator('[data-item="e2"]').click({ modifiers: ["ControlOrMeta"] })
  await page.locator("[data-bar]").getByRole("button", { name: "Alinear" }).click()
  const menu = page.getByRole("menu", { name: "Alinear" })
  await expect(menu).toBeVisible()
  const box = (await menu.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(right + 1)
  expect(box.y + box.height).toBeLessThanOrEqual(768)
  const spilled = await menu.getByRole("menuitem").evaluateAll(els =>
    els
      .filter(e => {
        const name = document.createRange()
        name.selectNodeContents(e.querySelector("span")!)
        const [a, b] = [name.getBoundingClientRect(), e.getBoundingClientRect()]
        return a.left < b.left - 1 || a.right > b.right + 1
      })
      .map(e => e.textContent),
  )
  expect(spilled).toEqual([])
})

test("ピクトの足元にキャプションを出すシェイプを選ぶと、ピクトの四隅と枠の左右だけにつまみが出て、ピクトの右下の角を引くとピクトが大きくなる", async ({
  page,
}) => {
  const book = "b1"
  const run = async (action: string, args: object, on: object) => {
    const r = await aiWrite(page, { action, args, on })
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true })
    return (await fullIds(page, r)).result as Record<string, string>
  }
  const pg = (
    await run(
      "@matomezu/base:page-add",
      { type: "@matomezu/slide-page:slide", title: "ピクトの角", into: { newBinder: "ピクトの角" } },
      { book },
    )
  ).page as string
  const it = (
    await run(
      "@matomezu/slide:slide-place",
      { item: "@matomezu/art:shape-person", at: { x: 200, y: 150 }, props: { caption: "利用者" } },
      { page: pg },
    )
  ).item as string
  await page.goto(bookScreenUrl(book, pg))
  const item = page.locator(`[data-item="${it}"]`)
  await expect(item).toBeVisible()
  await item.click()
  await expect(page.locator("[data-grip][data-figure]")).toHaveCount(4)
  const frame = page.locator("[data-grip]:not([data-figure])")
  expect(await frame.evaluateAll(gs => gs.map(g => g.getAttribute("data-grip")))).toEqual(["right", "left"])
  const before = (await item.boundingBox())!
  const br = (await page.locator('[data-grip="bottom-right"][data-figure]').boundingBox())!
  await page.mouse.move(br.x + br.width / 2, br.y + br.height / 2)
  await page.mouse.down()
  await page.mouse.move(br.x + 40, br.y + 40, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await item.boundingBox())!.height).toBeGreaterThan(before.height + 20)
})
