// 背景（ページの slide。背景を持つタイプ）の base での扱い: ツールボックスで置ける物、印刷区画、ミニマップ、背景の印刷の設定
import { expect, test } from "bun:test"
import { minimapMarks } from "../../../web/src/plugins/base/minimap/marks"
import { entrySheets, sheetsOfPage } from "../../../web/src/plugins/base/print-preview/entry-sheets"
import { type BackgroundPrint, PRINT_PREVIEW_BACKGROUND } from "../../../web/src/plugins/base/print-preview/settings"
import { placeableIn } from "../../../web/src/plugins/base/toolbox/toolbox"
import { DRAWING, drawingPage, SLIDE, testBook, withSlide } from "../../lineup"
import { CORE_CATALOG, pageTypeOf } from "../../support"

const ELLIPSE = "@matomezu/slide:slide-ellipse"
const backdrop = { id: "bg", item: ELLIPSE, x: 10, y: 10, w: 100, h: 60, props: {} }
const pages = ["p1", "p2"].map(id => withSlide(drawingPage(id, { title: id.slice(1) }), [backdrop]))

test("ツールボックスで置ける物は直している並びで変わる。背景を持つタイプは並びごと、本体のタイプはどちらの並びでも slide", () => {
  const drawing = pageTypeOf(DRAWING)
  expect(placeableIn(drawing, "slide")).toEqual(drawing.slide!.allowed)
  expect(placeableIn(drawing, "items")).toEqual(drawing.items.allowed)
  expect(placeableIn(pageTypeOf(SLIDE), "items")).toEqual(pageTypeOf(SLIDE).slide!.allowed) // 本体は、どちらの並びでも slide
})

test("背景だけの印刷区画は載らない（auto）。印刷対象が always なら中身が無くても載り、never でも auto と同じに載らない", () => {
  const sheetsFor = (background: BackgroundPrint) => sheetsOfPage(CORE_CATALOG, pages[0] as never, background)
  expect(sheetsFor("auto")?.filled).toEqual(new Set())
  expect(sheetsFor("always")?.filled).toBeNull()
  expect(sheetsFor("never")?.filled).toEqual(new Set())
})

test("ミニマップには背景を描かない", () => {
  expect(minimapMarks(CORE_CATALOG, pages[0] as never)).toEqual([])
})

test("可変ページで背景を必ず印刷するときは、背景だけの印刷区画も並べる（背景が中身の外枠の外にあっても数える）", () => {
  const far = { id: "far", item: ELLIPSE, x: 1300, y: 900, w: 100, h: 60, props: {} }
  const page = withSlide(drawingPage("p1", { title: "1", grows: true, items: [] }), [far])
  const sheetsFor = (background: BackgroundPrint) => sheetsOfPage(CORE_CATALOG, page, background)
  const always = sheetsFor("always")
  expect(always?.filled).toBeNull()
  expect(always?.columns).toBeGreaterThanOrEqual(2)
  expect(always?.rows).toBeGreaterThanOrEqual(2)
  const auto = sheetsFor("auto")
  expect(auto?.columns).toBe(1)
  expect(auto?.rows).toBe(1)
})

test("背景の印刷はブック 1 つに 1 つ: 選んだ値が、並べるページの全部に効く", () => {
  const printed = (value?: BackgroundPrint) => {
    const book = testBook("b1", "背景", pages, value ? { settings: { [PRINT_PREVIEW_BACKGROUND.id]: value } } : {})
    return entrySheets(CORE_CATALOG, { id: book.id, lineup: book.lineup, holder: book }).sheets.map(s => s.page)
  }
  expect(printed()).toEqual([])
  expect(printed("never")).toEqual([])
  expect(printed("always")).toEqual(["p1", "p2"])
})
