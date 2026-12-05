// スクロールする所（base/scroll-surface）: 中身の座標と見える所の行き来（geometry.ts）・紙を置かないページの倍率（core の zoomTo）・
// 拡大縮小のコマンドが使えるか・ミニマップを出すステージか（base/minimap/shown.ts）。どちらも、ビューがスクロールする所を知らせている間だけ

import { describe, expect, test } from "bun:test"
import { NO_PAPER, paperOf } from "../../../web/src/core/stage"
import { screenOf } from "../../../web/src/core/window"
import { minimapOnSurface, minimapShown } from "../../../web/src/plugins/base/minimap/shown"
import { SURFACE_SEEN, scrollSurfaceOf } from "../../../web/src/plugins/base/scroll-surface"
import {
  fitZoomOf,
  keepPoint,
  type SurfaceLayout,
  scrollToShow,
  seenOf,
} from "../../../web/src/plugins/base/scroll-surface/geometry"
import { ZOOM_MAX, ZOOM_MIN } from "../../../web/src/plugins/base/zoom"
import { HTML } from "../../../web/src/plugins/page-types/html/html"
import { isEnabled, isShown } from "../../../web/src/store/commands"
import { drawingPage, MARKDOWN, testBook, testPage } from "../../lineup"
import { newStore } from "../../support"

describe("中身の座標と見える所の行き来", () => {
  // 中身 800×2000 を倍率 0.5 で描き、400 だけ下へスクロールした、300×200 の見える所
  const l: SurfaceLayout = { at: { x: 0, y: -400 }, scale: 0.5, view: { w: 300, h: 200 } }
  const size = { w: 800, h: 2000 }

  test("見えている中身の範囲（中身の外は切る）", () => {
    expect(seenOf(l, size)).toEqual({ x: 0, y: 800, w: 600, h: 400 })
    // 中身の下の端より下を見ている
    expect(seenOf({ ...l, scale: 0.1 }, size)).toBeNull()
  })
  test("中身の点を左上に出すスクロールの量", () => {
    expect(scrollToShow(l, { x: 0, y: 1000 })).toEqual({ x: 0, y: 100 })
    expect(scrollToShow(l, { x: 0, y: 0 })).toEqual({ x: 0, y: -400 })
  })
  test("倍率が変わっても、見える所の点の下の中身の点を、その点に戻す", () => {
    const at = { x: 100, y: 50 }
    const after: SurfaceLayout = { ...l, scale: 1 } // スクロールの位置はそのまま、倍率だけ 2 倍
    const by = keepPoint(at, l, after)
    const under = (k: SurfaceLayout) => ({ x: (at.x - k.at.x) / k.scale, y: (at.y - k.at.y) / k.scale })
    const moved = { ...after, at: { x: after.at.x - by.x, y: after.at.y - by.y } }
    expect(under(moved)).toEqual(under(l))
  })
  test("全体を収める倍率は、幅と高さのきつい方。ZOOM_MIN～ZOOM_MAX で、1% 単位", () => {
    const view = { at: { x: 0, y: 0 }, scale: 1, view: { w: 848, h: 648 } }
    expect(fitZoomOf(1, view, { w: 800, h: 300 }, 24)).toBe(1)
    expect(fitZoomOf(1, view, { w: 800, h: 1200 }, 24)).toBe(0.5)
    // 今の倍率 0.5 で中身の 1px が 0.5px なら、同じ広さに入る倍率は同じ
    expect(fitZoomOf(0.5, { ...view, scale: 0.5 }, { w: 800, h: 1200 }, 24)).toBe(0.5)
    expect(fitZoomOf(1, view, { w: 800, h: 100000 }, 24)).toBe(ZOOM_MIN)
    expect(fitZoomOf(1, view, { w: 10, h: 10 }, 24)).toBe(ZOOM_MAX)
  })
})

describe("紙を置かないページ", () => {
  const book = testBook("b1", "見本", [
    testPage(HTML.id, "h1", { title: "h1", orientation: "portrait", html: "<p>a</p>" }),
    testPage(MARKDOWN, "m1", { title: "m1", orientation: "portrait" }),
    drawingPage("p1", { title: "p1" }),
  ])
  // ページを開き、told ならビューがスクロールする所を知らせた形にする
  const open = (page: string, told = true) => {
    const store = newStore({ books: [book] })
    store.actions.openPage("s1", page)
    store.actions.resizeStage("s1", { w: 800, h: 600 })
    if (told) store.setPluginState(SURFACE_SEEN.id, "s1", SEEN)
    return store
  }
  const SEEN = { size: { w: 794, h: 2000 }, layout: { at: { x: 0, y: 0 }, scale: 1, view: { w: 800, h: 600 } } }
  const stageOf = (store: ReturnType<typeof newStore>) => screenOf(store.state.getState().window).stages[0]!

  test("スクロールする所で描くのは、紙を置かず scrollSurface を書いたプレゼンテーションのページで、ビューが知らせている間だけ", () => {
    const html = open("h1")
    const catalog = html.catalog.core
    expect(paperOf(stageOf(html))).toBe(NO_PAPER)
    expect(scrollSurfaceOf(catalog, stageOf(html).opened, true)).toBe(true)
    expect(scrollSurfaceOf(catalog, stageOf(html).opened, false)).toBe(false)
    expect(scrollSurfaceOf(catalog, stageOf(open("m1")).opened, true)).toBe(true)
    expect(scrollSurfaceOf(catalog, stageOf(open("p1")).opened, true)).toBe(false)
  })

  test("倍率は変わり、ずらす量は変えない", () => {
    const store = open("h1")
    const before = stageOf(store)
    store.actions.command("s1", "@matomezu/base:zoom-in", null)
    expect(stageOf(store).zoom).toBe(1.1)
    expect(stageOf(store).pan).toEqual(before.pan)
    // ビューがスクロールする所を知らせていない間（マークダウンのソースだけのときなど）は変わらない
    const md = open("m1", false)
    md.actions.command("s1", "@matomezu/base:zoom-in", null)
    expect(stageOf(md).zoom).toBe(1)
  })

  test("拡大縮小のコマンドが出て、戻す・収めるはいつも押せる", () => {
    const store = open("h1")
    const state = store.state.getState()
    for (const id of ["@matomezu/base:zoom-in", "@matomezu/base:zoom-reset", "@matomezu/base:zoom-fit"] as const) {
      expect(isShown(store, state, "s1", id)).toBe(true)
      expect(isEnabled(store, state, "s1", id)).toBe(true)
    }
    const md = open("m1", false)
    expect(isShown(md, md.state.getState(), "s1", "@matomezu/base:zoom-in")).toBe(false)
  })

  test("ミニマップを出すのは、紙を置くページと、スクロールする所で描いているページ（印刷プレビューの間は出さない）", () => {
    const catalog = open("h1").catalog.core
    const html = stageOf(open("h1"))
    expect([minimapShown(catalog, html, true), minimapOnSurface(catalog, html, true)]).toEqual([true, true])
    expect(minimapShown(catalog, html, false)).toBe(false)
    const paper = stageOf(open("p1"))
    expect([minimapShown(catalog, paper, false), minimapOnSurface(catalog, paper, false)]).toEqual([true, false])
    expect(minimapShown(catalog, stageOf(open("m1")), true)).toBe(true)
    const preview = { opened: html.opened, mode: { ...html.mode, kind: "print-preview" } as never }
    expect(minimapShown(catalog, preview, true)).toBe(false)
  })
})
