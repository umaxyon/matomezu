// ウィジェット draw-page（base/draw-page）: 裏窓で、名指されたページを印刷と同じ見た目で描き、描いた矩形を 1 度だけ知らせる。
// 範囲が無ければページ全体を窓に収まるよう縮め（大きくはしない）、あればその所だけを倍率で描く。ページが無ければ無いと知らせる

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { DRAW_PAGE } from "../../../web/src/plugins/base/draw-page/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT, drawPageLayout } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { DrawRequest, DrawResult } from "../../../web/src/store/options"
import { onlyOpened } from "../../../web/src/ui/layout"
import { assembleUiOf } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { blocksOf } from "../../boxes"
import { drawingPage, MARKDOWN, testBook, testPage } from "../../lineup"
import { savedRows } from "../../support"

afterEach(cleanup)

const BOOK = testBook("b", "B", [
  testPage(MARKDOWN, "m", { title: "M", orientation: "portrait", text: "# 見出し\n\n本文" }),
  drawingPage("p", {
    title: "P",
    items: [
      {
        id: "s",
        item: "@matomezu/box:shape-nest-box",
        x: 40,
        y: 40,
        w: 160,
        h: 80,
        props: {},
        blocks: blocksOf("s", "箱"),
      },
    ],
  }),
])

function draw(order: Omit<DrawRequest, "done">) {
  const told: DrawResult[] = []
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    saved: savedRows([BOOK]),
    lang: "ja",
    drawRequest: { ...order, done: result => told.push(result) },
  })
  const View = DRAW_PAGE.view
  const { container } = render(
    <MatomezuProvider
      instance={instance}
      layout={onlyOpened(drawPageLayout(DEFAULT_LAYOUT), instance.plugins, assembleUiOf(instance))}
    >
      <View />
    </MatomezuProvider>,
  )
  return { told, frame: container.firstElementChild as HTMLElement | null }
}

describe("ウィジェット draw-page", () => {
  test("範囲が無ければ、ページ全体を窓に収め、その大きさを知らせる（窓より小さいページは大きくしない）", () => {
    const big = draw({ page: "p", scale: 1, width: 1568, height: 1568 })
    expect(big.told).toEqual([{ x: 0, y: 0, w: 1123, h: 794 }])
    expect(big.frame?.textContent).toContain("箱")
    cleanup()
    const small = draw({ page: "p", scale: 1, width: 500, height: 500 })
    expect(small.told).toEqual([{ x: 0, y: 0, w: 500, h: Math.floor(794 * (500 / 1123)) }])
  })

  test("範囲があれば、その所だけを倍率で描く", () => {
    const { told, frame } = draw({
      page: "p",
      area: { x: 10, y: 20, w: 100, h: 50 },
      scale: 2,
      width: 200,
      height: 100,
    })
    expect(told).toEqual([{ x: 0, y: 0, w: 200, h: 100 }])
    expect([frame?.style.width, frame?.style.height]).toEqual(["200px", "100px"])
    expect(frame?.innerHTML).toContain("scale(2) translate(-10px, -20px)")
  })

  test("測ってから描くページは、測り終えてから、紙を並べた広さを 1 度だけ知らせる", async () => {
    const { told } = draw({ page: "m", scale: 1, width: 1568, height: 1568 })
    await act(async () => {
      await new Promise(r => setTimeout(r, 50))
    })
    // happy-dom は文字を並べないので、測った高さは見ない（紙の幅と、知らせが 1 度だけな事を見る）
    expect(told).toHaveLength(1)
    expect(told[0]).toMatchObject({ x: 0, y: 0, w: 794 })
  })

  test("ページが無ければ、無いと知らせる", () => {
    expect(draw({ page: "none", scale: 1, width: 1568, height: 1568 }).told).toEqual([{ error: "no-page" }])
  })
})
