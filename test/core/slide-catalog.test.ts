// ページの slide（形だけの並び）の土台の扱い: 台帳アセンブルの誤り（E042・E043・E433・E434・slide の E134・E435・バインダ背景の E438）、拡大率、読み込み（W007・W028）、置けるアイテムの一本化（attach・テーマキー・ツールボックス）

import { expect, test } from "bun:test"
import { checkBooks } from "../../web/src/core/book-read"
import { buildCoreCatalog } from "../../web/src/core/core-catalog"
import { checkCoreCatalog } from "../../web/src/core/core-catalog-check"
import { attachedTo } from "../../web/src/core/def/action"
import { placeableOf } from "../../web/src/core/def/page-type"
import { warningText } from "../../web/src/core/warnings"
import { tokenDefsOf } from "../../web/src/plugins/base/book-look/look"
import { itemMinimapMarks, NOT_DRAWN } from "../../web/src/plugins/base/minimap/marks"
import { NO_GROW } from "../../web/src/plugins/base/place/grow"
import { ON_SLIDE_CHECK } from "../../web/src/plugins/base/place/on-slide-check"
import { filledSheets } from "../../web/src/plugins/base/print-preview/filled"
import { panelOf, shapesButtonAt, toolboxOf } from "../../web/src/plugins/base/toolbox/toolbox"
import { DRAWING, MARKDOWN, SLIDE, testBinder, testBook, testPage, withSlide } from "../lineup"
import { BUILTIN_PARTS, CORE_CATALOG, pageTypeOf } from "../support"

const slideType = pageTypeOf(SLIDE)
const TEXT = "@matomezu/slide:slide-text"
const page = testPage(SLIDE, "p1", { title: "P", paper: "@matomezu/base:ratio-16x9" })
const bookWith = (slide: object[]) => testBook("s1", "S", [testBinder("s1-slides", "S", SLIDE, withSlide(page, slide))])

test("slide に置けるのは形だけ（E042）", () => {
  const withLine = { ...slideType, slide: { allowed: ["@matomezu/line:connector-line"] } }
  const parts = (t: typeof slideType) => ({
    ...BUILTIN_PARTS,
    pageTypes: BUILTIN_PARTS.pageTypes.map(b => (b === slideType ? t : b)),
  })
  expect(checkCoreCatalog(parts(withLine)).map(p => p.code)).toContain("E042")
})

test("バインダ背景は、バインダにまとまり slide を本体にするタイプが持つ（E438）", () => {
  const parts = (t: typeof slideType) => ({
    ...BUILTIN_PARTS,
    pageTypes: BUILTIN_PARTS.pageTypes.map(b => (b === slideType ? t : b)),
  })
  const codes = (t: typeof slideType) => checkCoreCatalog(parts(t)).map(p => p.code)
  expect(codes(slideType)).not.toContain("E438")
  expect(codes({ ...slideType, slide: { ...slideType.slide!, background: true } })).toContain("E438")
  expect(codes({ ...slideType, grouping: "none" as const })).toContain("E438")
})

test("slide.scaled に書けるのは allowed の形で、拡大率は正（E433・E434）。大きさを項目に写す形は書けない（slide の E435）", () => {
  const parts = (t: typeof slideType) => ({
    ...BUILTIN_PARTS,
    pageTypes: BUILTIN_PARTS.pageTypes.map(b => (b === slideType ? t : b)),
  })
  const slide = slideType.slide!
  const outside = { ...slideType, slide: { ...slide, scaled: { items: ["@matomezu/box:shape-box"], scale: 2 } } }
  expect(checkCoreCatalog(parts(outside)).map(p => p.code)).toContain("E433")
  const zero = { ...slideType, slide: { ...slide, scaled: { items: [TEXT], scale: 0 } } }
  expect(checkCoreCatalog(parts(zero)).map(p => p.code)).toContain("E434")
  const scrap = "@matomezu/scrap:shape-scrap-box"
  const writes = { ...slideType, slide: { ...slide, scaled: { items: [scrap], scale: 2 } } }
  const catalog = { ...CORE_CATALOG, pageTypes: new Map([[SLIDE, writes]]) } as unknown as typeof CORE_CATALOG
  expect(ON_SLIDE_CHECK(catalog).map(p => p.code)).toEqual(["E435"])
})

test("slide.scaled の形は拡大率を持ち、持たなければ形に合わない読めないページ。ほかの形は拡大率を持てない（W028）", () => {
  const rounded = { id: "r", item: "@matomezu/shape:shape-rounded", x: 0, y: 0, w: 230.4, h: 96, props: {} }
  expect(checkBooks(CORE_CATALOG, [bookWith([{ ...rounded, scale: 2.4 }])]).books).toHaveLength(1)
  expect(checkBooks(CORE_CATALOG, [bookWith([rounded])]).warnings.map(w => w.code)).toEqual(["W028"])
  const text = { id: "t", item: TEXT, x: 0, y: 0, w: 100, h: 40, scale: 2, props: { text: "a" } }
  expect(checkBooks(CORE_CATALOG, [bookWith([text])]).warnings.map(w => w.code)).toEqual(["W028"])
})

test("同じ形を、片方のタイプだけが slide.scaled に書いたら、拡大率を持つかはタイプごとに決まる", () => {
  const { scaled: _, ...unscaled } = slideType.slide!
  const plain = { ...slideType, id: "@matomezu/slide-page:slide-plain", slide: unscaled }
  const catalog = buildCoreCatalog({ ...BUILTIN_PARTS, pageTypes: [...BUILTIN_PARTS.pageTypes, plain] })
  const rounded = { id: "r", item: "@matomezu/shape:shape-rounded", x: 0, y: 0, w: 230.4, h: 96, props: {} }
  const reads = (type: string, shape: object) =>
    catalog.pageSchemas.get(type)!.safeParse({ ...page, type, slide: [shape] }).success
  expect([reads(SLIDE, { ...rounded, scale: 2.4 }), reads(SLIDE, rounded)]).toEqual([true, false])
  expect([reads(plain.id, { ...rounded, scale: 2.4 }), reads(plain.id, rounded)]).toEqual([false, true])
})

test("slide のアイテムは、機能台帳に無ければ W007 で残し、allowed に無い形を持つページは形に合わない読めないページ（W028。ブックごと読めない）", () => {
  const text = { id: "t", item: TEXT, x: 0, y: 0, w: 100, h: 40, props: { text: "a" } }
  const star = { id: "s", item: "@foo/stars:star", x: 0, y: 0, props: {} }
  expect(checkCoreCatalog(BUILTIN_PARTS)).toEqual([])
  const kept = checkBooks(CORE_CATALOG, [bookWith([text, star])])
  expect(kept.books).toHaveLength(1)
  expect(kept.partial.map(warningText)).toEqual([
    "W007 @foo/stars: book s1 (S): it has @foo/stars:star, not in the catalog (kept as they are)",
  ])
  const box = { id: "b", item: "@matomezu/box:shape-nest-box", x: 0, y: 0, props: {} }
  const misfit = checkBooks(CORE_CATALOG, [bookWith([box])])
  expect(misfit.books).toEqual([])
  expect(misfit.warnings.map(w => w.code)).toEqual(["W028"])
})

test("置けるアイテムは items.allowed と slide.allowed の合わせ: アクションの attach・テーマキー・ツールボックスが同じ物を見る", () => {
  expect(placeableOf(slideType)).toEqual(slideType.slide!.allowed)
  const update = BUILTIN_PARTS.actions.find(a => a.id === "@matomezu/slide:slide-update")!
  expect(attachedTo(update, slideType)).toBe(true)
  const drawing = pageTypeOf(DRAWING)
  expect(attachedTo(update, drawing)).toBe(true) // 図面は背景（slide）を持つ
  const markdown = pageTypeOf(MARKDOWN)
  expect(attachedTo(update, markdown)).toBe(false)
  // slide にだけ置けるアイテムのテーマキーも、タイプの宣言に入る
  const box = BUILTIN_PARTS.items.find(i => i.id === "@matomezu/list:shape-list")!
  expect(box.tokens.length).toBeGreaterThan(0)
  const onlySlide = { ...drawing, items: { ...drawing.items, allowed: [] }, slide: { allowed: [box.id] } }
  const ids = tokenDefsOf(CORE_CATALOG, onlySlide).map(d => d.id)
  for (const t of box.tokens) expect(ids).toContain(t.id)
  // ツールボックスに出すのは、ツールボックスに出す形だけ（同梱画像は配布元が用意し、スクラップボックスはスクラップトレイから置き、テキストレンジとシェイプと中に文字を書く形はシェイプパネルに並ぶ。
  // 中に文字を書く形のうち星形は、中身ごとは拡大しない。リストは中身ごと拡大するが、ツールボックスに出す）
  const scaled = slideType.slide!.scaled?.items ?? []
  expect(scaled).toContain("@matomezu/list:shape-list")
  const panel = slideType.slide!.allowed.filter(
    id => (scaled.includes(id) && id !== "@matomezu/list:shape-list") || id === "@matomezu/shape:shape-star",
  )
  expect(panelOf(CORE_CATALOG, SLIDE, "items")).toEqual(panel as never)
})

test("スライドと背景のツールボックスは、描画シェイプ、「形」のボタン、リストの順に並ぶ", () => {
  const drawn = ["text", "rectangle", "ellipse", "line", "block-arrow", "callout", "pattern", "curve"]
  const order = [...drawn.map(n => `@matomezu/slide:slide-${n}`), "@matomezu/list:shape-list"]
  for (const [type, edits] of [
    [SLIDE, "items"],
    [DRAWING, "slide"],
  ] as const) {
    expect(toolboxOf(CORE_CATALOG, type, edits)).toEqual(order as never)
    expect(shapesButtonAt(CORE_CATALOG, type, edits)).toBe(drawn.length)
  }
})

test("ミニマップと印刷区画の既定は、ページの slide の形も数える（形の定義の minimap。無いなら置いた四角）", () => {
  const ellipse = {
    id: "e",
    item: "@matomezu/slide:slide-ellipse",
    x: 10,
    y: 20,
    w: 100,
    h: 50,
    props: {},
  }
  const line = {
    id: "l",
    item: "@matomezu/slide:slide-line",
    x: 0,
    y: 0,
    w: 200,
    h: 100,
    props: { to: { x: 1, y: 0.5 } },
  }
  // 文字枠は箱があるものだけを描く
  const text = { id: "t", item: TEXT, x: 5, y: 6, w: 40, h: 30, props: { text: "a", box: { fill: "#ffffff" } } }
  const bare = { id: "t2", item: TEXT, x: 50, y: 60, w: 40, h: 30, props: { text: "b" } }
  const rectangle = { id: "r", item: "@matomezu/slide:slide-rectangle", x: 30, y: 40, w: 60, h: 20, props: {} }
  const p = { ...page, slide: [ellipse, line, text, bare, rectangle] } as never
  expect(
    itemMinimapMarks(CORE_CATALOG, p, { setting: () => undefined as never, grow: NO_GROW, drawn: () => NOT_DRAWN }),
  ).toEqual([
    { kind: "ellipse", x: 10, y: 20, w: 100, h: 50 },
    {
      kind: "polyline",
      points: [
        { x: 0, y: 0 },
        { x: 200, y: 50 },
      ],
    },
    { kind: "rect", x: 5, y: 6, w: 40, h: 30, rx: 0 },
    { kind: "rect", x: 30, y: 40, w: 60, h: 20 },
  ])
  expect(filledSheets(CORE_CATALOG, { ...page, slide: [text] } as never)?.size).toBe(1)
  expect(filledSheets(CORE_CATALOG, { ...page, slide: [] } as never)?.size).toBe(0)
  // 紙の左か上の外に丸ごと出た形だけのスライドは、何も載っていない（白紙を刷らない）
  const outside = [
    { ...text, id: "l", x: -1500, w: 200 },
    { ...text, id: "u", y: -500, h: 40 },
  ]
  expect(filledSheets(CORE_CATALOG, { ...page, slide: outside } as never)?.size).toBe(0)
})

test("slide のアクション（attach.slides）は、slide を持つタイプに付く", () => {
  const drawing = pageTypeOf(DRAWING)
  const place = BUILTIN_PARTS.actions.find(a => a.id === "@matomezu/slide:slide-place")!
  const { slide: _, ...noSlide } = drawing
  expect(attachedTo(place, drawing)).toBe(true)
  expect(attachedTo(place, noSlide)).toBe(false)
})

test("吹き出しと矢印は、文字枠を置けるページのタイプのどれにも置ける", () => {
  const CALLOUT = "@matomezu/slide:slide-callout"
  const ARROW = "@matomezu/slide:slide-block-arrow"
  const types = [
    "@matomezu/slide-page:slide",
    "@matomezu/drawing:drawing",
    "@matomezu/flowchart:flowchart",
    "@matomezu/tree:tree",
    "@matomezu/dir:dir",
  ]
  for (const type of types) {
    const placeable = placeableOf(pageTypeOf(type as never))
    expect([type, placeable.includes(TEXT), placeable.includes(CALLOUT), placeable.includes(ARROW)]).toEqual([
      type,
      true,
      true,
      true,
    ])
  }
})
