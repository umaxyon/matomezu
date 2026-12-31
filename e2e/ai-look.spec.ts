// AI に見せる描いた結果（read_page の colors と truncated）が、ブラウザが描いた物と合う: 色は getComputedStyle の色、切れは … で切った要素の幅
import { NEST_BOX } from "../test/boxes"
import { testBook, testPage } from "../test/lineup"
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiPerform, aiWrite } from "./helpers/ai"
import { bookScreenUrl, openFirstBook } from "./helpers/url"

const LONG = "とても長いキャプションがここに続いていて、この形の幅には収まりきらない"
const box = (id: string, x: number, props: object = {}, rest: object = {}) => ({
  id,
  item: NEST_BOX,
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
          box("primary", 40, { color: "primary" }, { y: 180 }),
          box("pale", 240, { color: "#fde68a" }, { y: 180 }),
          box("themed", 440, { theme: "@matomezu/base:sticky" }, { w: 300, h: 240, shapes: [box("inner", 20)] }),
        ],
      }),
      testPage("@matomezu/flowchart:flowchart", "p2", {
        title: "形",
        items: [
          { id: "h", item: "@matomezu/shape:shape-hexagon", x: 40, y: 40, w: 120, h: 48, props: { caption: LONG } },
        ],
      }),
      testPage("@matomezu/flowchart:flowchart", "p3", {
        title: "色",
        items: [
          { id: "h1", item: "@matomezu/shape:shape-hexagon", x: 40, y: 40, w: 160, h: 48, props: { caption: "a" } },
          {
            id: "h2",
            item: "@matomezu/shape:shape-hexagon",
            x: 40,
            y: 240,
            w: 160,
            h: 48,
            props: { caption: "b", color: "#224488" },
          },
          { id: "l1", item: "@matomezu/line:connector-line", from: "h1", to: "h2", props: {} },
        ],
      }),
      testPage("@matomezu/drawing:drawing", "p4", {
        title: "リスト",
        items: [
          {
            id: "L",
            item: "@matomezu/list:shape-list",
            x: 40,
            y: 40,
            w: 240,
            h: 200,
            props: { caption: "リスト", color: "warn" },
            children: [{ id: "r1", item: "list.row", props: { caption: "行", body: "", rule: false } }],
          },
          { id: "D", item: "@matomezu/data:shape-data", x: 340, y: 40, w: 240, h: 200, props: { caption: "表" } },
        ],
      }),
      testPage("@matomezu/tree:tree", "p5", {
        title: "木",
        root: {
          id: "t0",
          caption: "根",
          children: [
            { id: "t1", caption: "子", children: [] },
            { id: "t2", caption: "色", color: "#226644", children: [] },
          ],
        },
      }),
      testPage("@matomezu/dir:dir", "p6", {
        title: "ディレクトリ",
        root: { id: "d0", kind: "folder", name: "proj", children: [{ id: "d1", kind: "file", name: "a.ts" }] },
      }),
    ]),
  ],
})

type Color = string | { light: string; dark: string }
interface Look {
  colors: {
    defaults: Record<string, Record<string, Color>>
    overrides: Record<string, Record<string, Color>>
    paper: Color
  }
  truncated: { id: string; parts: string[]; fixes?: { action: string; args: Record<string, unknown> }[] }[]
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
    const paint = colors.overrides[id] ?? colors.defaults[NEST_BOX] ?? {}
    expect(await drawnBox(page, id), id).toEqual({
      fill: lightOf(paint.fill),
      text: lightOf(paint.text),
      line: lightOf(paint.line),
    })
  }
  expect(Object.keys(colors.overrides).sort()).toEqual(["pale", "primary", "red", "themed"])
  // 暗い紙で代表色が淡い色に切り替わった箱も、じかに淡い色を塗った箱も濃い文字になる。
  await aiWrite(page, {
    action: "@matomezu/base:page-update",
    on: { page: "p1" },
    args: { settings: { "@matomezu/base:page-paper-color": "#101e2b" } },
  })
  const onDark = (await readPage(page, "p1")).colors
  for (const [id, fill] of [
    ["primary", "#9cdcec"],
    ["pale", "#fde68a"],
  ] as const) {
    await expect.poll(() => drawnBox(page, id)).toMatchObject({ fill, text: "#163246" })
    expect(onDark.overrides[id]?.text, id).toEqual("#163246")
  }
})

test("形のキャプションが切れていると答え、添えた直すアクションを行うと画面でも … で切れない", async ({ page }) => {
  await page.goto(bookScreenUrl("b1", "p2"))
  const caption = page.locator('[data-item="h"] [data-align]')
  const cut = () => caption.evaluate(e => e.scrollWidth > e.clientWidth)
  await expect(caption).toBeVisible()
  expect(await cut()).toBe(true)
  const [hexagon] = (await readPage(page, "p2")).truncated
  expect(hexagon).toMatchObject({ id: "h", parts: ["caption"] })
  expect(hexagon?.fixes?.map(f => f.action)).toEqual(["@matomezu/paper:item-resize"])
  for (const fix of hexagon?.fixes ?? []) await aiPerform(page, { ...fix, on: { page: "p2" } })
  await expect.poll(async () => (await caption.boundingBox())?.width ?? 0).toBeGreaterThan(200)
  expect(await cut()).toBe(false)
  expect((await readPage(page, "p2")).truncated).toEqual([])
})

// 色を見る物: read_page の colors で引く名前（既定と違えば id、同じなら既定の種類）と、画面の要素（物の要素から辿る CSS の選び方）とその CSS の色の項目
const PAINTED = [
  {
    page: "p3",
    id: "h1",
    kind: "@matomezu/shape:shape-hexagon",
    root: '[data-item="h1"]',
    probes: { fill: ["svg polygon", "fill"], line: ["svg polygon", "stroke"], text: ["[data-align]", "color"] },
  },
  {
    page: "p3",
    id: "h2",
    kind: "@matomezu/shape:shape-hexagon",
    root: '[data-item="h2"]',
    probes: { fill: ["svg polygon", "fill"], line: ["svg polygon", "stroke"], text: ["[data-align]", "color"] },
  },
  {
    page: "p3",
    id: "l1",
    kind: "@matomezu/line:connector-line",
    root: '[data-item="l1"]',
    probes: { line: ["polyline", "stroke"] },
  },
  {
    page: "p4",
    id: "L",
    kind: "@matomezu/list:shape-list",
    root: '[data-item="L"]',
    probes: {
      fill: ["[data-zebra]", "background-color"],
      line: ["[data-zebra]", "border-top-color"],
      text: ["[data-zebra]", "color"],
    },
  },
  {
    page: "p4",
    id: "D",
    kind: "@matomezu/data:shape-data",
    root: '[data-item="D"]',
    probes: {
      fill: ["[data-empty]", "background-color"],
      line: ["[data-empty]", "border-top-color"],
      text: ["[data-empty]", "color"],
    },
  },
  {
    page: "p5",
    id: "t1",
    kind: "node",
    root: '[data-node="t1"]',
    probes: { fill: ["", "background-color"], line: ["", "border-top-color"], text: ["", "color"] },
  },
  {
    page: "p5",
    id: "t2",
    kind: "node",
    root: '[data-node="t2"]',
    probes: { fill: ["", "background-color"], line: ["", "border-top-color"], text: ["", "color"] },
  },
  { page: "p6", id: "d1", kind: "row", root: '[data-node="d1"]', probes: { text: ["", "color"] } },
] as const

// 要素の CSS の色の項目 prop の色（#rrggbb。透ける色は紙の色 paper に重ねる）
const drawnColor = (page: Page, selector: string, prop: string, paper: string) =>
  page.evaluate(
    ({ selector, prop, paper }) => {
      const el = document.querySelector(selector)
      if (!el) return null
      const value = getComputedStyle(el).getPropertyValue(prop)
      const scale = value.startsWith("color(srgb") ? 255 : 1 // color-mix() の色は color(srgb r g b / a)（0〜1）で返る
      const [r = 0, g = 0, b = 0, a = 1] = (value.match(/[\d.]+/g) ?? []).map((n, i) => Number(n) * (i < 3 ? scale : 1))
      const under = [1, 3, 5].map(i => Number.parseInt(paper.slice(i, i + 2), 16))
      return `#${[r, g, b]
        .map((c, i) => Math.round(c * a + (under[i] ?? 0) * (1 - a)))
        .map(n => n.toString(16).padStart(2, "0"))
        .join("")}`
    },
    { selector, prop, paper },
  )

test("形・線・リスト・データ・木の節・ディレクトリの行の描いた色は、どれも画面が描いた色と同じ", async ({ page }) => {
  for (const id of ["p3", "p4", "p5", "p6"]) {
    await page.goto(bookScreenUrl("b1", id))
    const { colors } = await readPage(page, id)
    const paper = lightOf(colors.paper) as string
    for (const p of PAINTED.filter(p => p.page === id)) {
      await expect(page.locator(p.root).first()).toBeAttached()
      const paint = colors.overrides[p.id] ?? colors.defaults[p.kind] ?? {}
      for (const [role, [inner, prop]] of Object.entries(p.probes)) {
        const selector = inner === "" ? p.root : `${p.root} ${inner}`
        expect(paint[role], `${p.id} ${role}`).toBeDefined()
        expect(await drawnColor(page, selector, prop, paper), `${p.id} ${role}`).toBe(lightOf(paint[role]))
      }
    }
  }
})
