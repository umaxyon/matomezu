// 背景（ページの slide。背景を持つタイプ）の base での扱い: ツールボックスで置ける物、印刷区画、ミニマップ、ページの設定の背景の印刷
import { expect, test } from "bun:test"
import { slideIsBackground } from "../../../web/src/core/def/page-type"
import { minimapMarks } from "../../../web/src/plugins/base/minimap/marks"
import { sheetsOfPage } from "../../../web/src/plugins/base/print-preview/entry-sheets"
import { placeableIn } from "../../../web/src/plugins/base/toolbox/toolbox"
import { DRAWING, drawingPage, SLIDE, withSlide } from "../../lineup"
import { BUILTIN_PARTS, CORE_CATALOG } from "../../support"

const typeOf = (id: string) => BUILTIN_PARTS.pageTypes.find(t => t.id === id)!
const ELLIPSE = "@matomezu/slide:slide-ellipse"
const backdrop = { id: "bg", item: ELLIPSE, x: 10, y: 10, w: 100, h: 60, props: {} }
const pages = ["p1", "p2"].map(id => withSlide(drawingPage(id, { title: id.slice(1) }), [backdrop]))

test("ツールボックスで置ける物は直している並びで変わる。背景を持つタイプは並びごと、本体のタイプはどちらの並びでも slide", () => {
  const drawing = typeOf(DRAWING)
  expect(placeableIn(drawing, "slide")).toEqual(drawing.slide!.allowed)
  expect(placeableIn(drawing, "items")).toEqual(drawing.items.allowed)
  expect(placeableIn(typeOf(SLIDE), "items")).toEqual(typeOf(SLIDE).slide!.allowed) // 本体は、どちらの並びでも slide
})

test("背景だけの印刷区画は載らない（auto）。印刷対象が always なら中身が無くても載り、never でも auto と同じに載らない", () => {
  const sheetsFor = (setting?: string) => {
    const page = { ...pages[0], ...(setting ? { settings: { "@matomezu/base:background-print": setting } } : {}) }
    return sheetsOfPage(CORE_CATALOG, page as never)
  }
  expect(sheetsFor()?.filled).toEqual(new Set())
  expect(sheetsFor("always")?.filled).toBeNull()
  expect(sheetsFor("never")?.filled).toEqual(new Set())
})

test("ミニマップには背景を描かない", () => {
  expect(minimapMarks(CORE_CATALOG, pages[0] as never)).toEqual([])
})

test("可変ページで背景を必ず印刷するときは、背景だけの印刷区画も並べる（背景が中身の外枠の外にあっても数える）", () => {
  const far = { id: "far", item: ELLIPSE, x: 1300, y: 900, w: 100, h: 60, props: {} }
  const page = withSlide(drawingPage("p1", { title: "1", grows: true, items: [] }), [far])
  const sheetsFor = (setting?: string) => {
    const p = { ...page, ...(setting ? { settings: { "@matomezu/base:background-print": setting } } : {}) }
    return sheetsOfPage(CORE_CATALOG, p)
  }
  const always = sheetsFor("always")
  expect(always?.filled).toBeNull()
  expect(always?.columns).toBeGreaterThanOrEqual(2)
  expect(always?.rows).toBeGreaterThanOrEqual(2)
  const auto = sheetsFor()
  expect(auto?.columns).toBe(1)
  expect(auto?.rows).toBe(1)
})

test("背景を持つタイプは、ページの設定に背景の印刷（BACKGROUND_PRINT）を並べる", () => {
  const withBackground = BUILTIN_PARTS.pageTypes.filter(t => slideIsBackground(t))
  expect(withBackground.length).toBeGreaterThan(0)
  for (const t of withBackground) expect(t.settings ?? []).toContain("@matomezu/base:background-print")
})
