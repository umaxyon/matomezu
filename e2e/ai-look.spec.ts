// AI に見せる描いた結果（read_page の colors と truncated）が、ブラウザが描いた物と合う: 色は getComputedStyle の色、切れは … で切った要素の幅
import { testBook, testPage } from "../test/lineup"
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { bookScreenUrl, openFirstBook } from "./helpers/url"

const NEST = "@matomezu/box:shape-nest-box"
const LONG = "とても長いキャプションがここに続いていて、この形の幅には収まりきらない"
const box = (id: string, x: number, props: object = {}, rest: object = {}) => ({
  id,
  item: NEST,
  x,
  y: 40,
  w: 160,
  h: 80,
  props,
  blocks: [{ id: `${id}-b`, text: id, align: "left" }],
  ...rest,
})

test.use({
  books: [
    testBook("b1", "色", [
      testPage("@matomezu/drawing:drawing", "p1", {
        title: "箱",
        items: [
          box("plain", 40),
          box("red", 240, { color: "#ff0000" }),
          box("themed", 440, { theme: "@matomezu/base:sticky" }, { w: 300, h: 240, shapes: [box("inner", 20)] }),
        ],
      }),
      testPage("@matomezu/flowchart:flowchart", "p2", {
        title: "形",
        items: [
          { id: "h", item: "@matomezu/shape:shape-hexagon", x: 40, y: 40, w: 120, h: 48, props: { caption: LONG } },
        ],
      }),
    ]),
  ],
})

type Color = string | { light: string; dark: string }
interface Look {
  colors: { defaults: Record<string, Record<string, Color>>; shapes: Record<string, Record<string, Color>> }
  truncated: { id: string; parts: string[]; w?: number; h?: number }[]
}

const readPage = async (page: Page, id: string): Promise<Look> =>
  (await page.request.get(`/api/ai/pages/${id}`, { headers: await joinedAiAuth() })).json()

// 明るい紙で描いた色（明暗で違えば明るい方）
const lightOf = (c: Color | undefined) => (typeof c === "object" ? c.light : c)

// 形 id の箱の要素（中の形の箱でなく、その形の物）の、塗り・文字・枠線の色（#rrggbb）
const drawnBox = (page: Page, id: string) =>
  page.evaluate(id => {
    const item = document.querySelector(`[data-item="${id}"]`)
    const el = [...(item?.querySelectorAll("[data-valign]") ?? [])].find(e => e.closest("[data-item]") === item)
    if (!el) return null
    const css = getComputedStyle(el)
    const hex = (rgb: string) =>
      `#${(rgb.match(/\d+/g) ?? [])
        .slice(0, 3)
        .map(n => Number(n).toString(16).padStart(2, "0"))
        .join("")}`
    return { fill: hex(css.backgroundColor), text: hex(css.color), line: hex(css.borderTopColor) }
  }, id)

test("箱の色は、既定の色・色を当てた箱・テーマを持つ箱・その中の箱（親のテーマを継がない）のどれも、画面が描いた色と同じ", async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(page.locator('[data-item="inner"]')).toBeVisible()
  const { colors } = await readPage(page, "p1")
  for (const id of ["plain", "red", "themed", "inner"]) {
    const paint = colors.shapes[id] ?? colors.defaults[NEST] ?? {}
    expect(await drawnBox(page, id), id).toEqual({
      fill: lightOf(paint.fill),
      text: lightOf(paint.text),
      line: lightOf(paint.line),
    })
  }
  expect(Object.keys(colors.shapes).sort()).toEqual(["red", "themed"])
})

test("形のキャプションが切れていると答え、要る幅にすると画面でも … で切れない", async ({ page }) => {
  await page.goto(bookScreenUrl("b1", "p2"))
  const caption = page.locator('[data-item="h"] [data-align]')
  const cut = () => caption.evaluate(e => e.scrollWidth > e.clientWidth)
  await expect(caption).toBeVisible()
  expect(await cut()).toBe(true)
  const [hexagon] = (await readPage(page, "p2")).truncated
  expect(hexagon).toMatchObject({ id: "h", parts: ["caption"] })
  await aiPerform(page, {
    action: "@matomezu/paper:item-resize",
    args: { item: "h", w: hexagon?.w },
    on: { page: "p2" },
  })
  await expect.poll(async () => (await caption.boundingBox())?.width ?? 0).toBeGreaterThan(200)
  expect(await cut()).toBe(false)
  expect((await readPage(page, "p2")).truncated).toEqual([])
})
