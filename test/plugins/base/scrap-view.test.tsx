// スクラップのビュー（base/scrap/ScrapView）: 指したページを、そのブックの物で、範囲 × 倍率の枠に描く。指す先が無ければ枠だけを描く

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import { pagesOf } from "../../../web/src/core/book"
import type { PageOf } from "../../../web/src/core/schema/book"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { NOT_MEASURED } from "../../../web/src/plugins/base/print-preview/measures-state"
import type { PrintSheetProps } from "../../../web/src/plugins/base/print-preview/sheet-props"
import { DrawnSheet, ScrapView } from "../../../web/src/plugins/base/scrap/ScrapView"
import { MARKDOWN_PRESENTATION } from "../../../web/src/plugins/page-types/markdown/markdown"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { takeStoppedViews } from "../../../web/src/testing"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { blocksOf } from "../../boxes"
import { type DRAWING, drawingPage, MARKDOWN, testBook, testPage } from "../../lineup"
import { savedRows } from "../../support"

afterEach(cleanup)

const box = (id: string, x: number) => ({
  id,
  item: "@matomezu/box:shape-nest-box",
  x,
  y: 40,
  w: 160,
  h: 80,
  props: {},
  blocks: blocksOf(id, id),
})

const drawing = (id: string, settings?: PageOf<typeof DRAWING>["settings"]) =>
  testBook(id, id, [
    drawingPage(`p${id}`, {
      title: "P",
      ...(settings ? { settings } : {}),
      items: [
        box("a", 40),
        box("b", 400),
        { id: "l1", item: "@matomezu/line:connector-line", from: "a", to: "b", props: {} },
      ],
    }),
  ])

// x はテーマと線の引き方を選んだブック、y は何も選んでいないブック（ページ px・py に、同じ id の箱と線がある）
const X = drawing("x", { "@matomezu/base:page-theme": "sticky", "@matomezu/line:line-route": "straight" })
const Y = drawing("y")

function setup(extra: readonly object[] = [], plugins: typeof BUILTIN_UI = BUILTIN_UI) {
  const instance = createMatomezu({
    plugins,
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    saved: savedRows([X, Y, ...extra]),
    lang: "ja",
  })
  instance.actions.resizeStage("s1", { w: 1400, h: 1000 })
  const wrap = (node: React.ReactNode) => (
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      {node}
    </MatomezuProvider>
  )
  return { instance, wrap }
}

describe("スクラップの中（ScrapView）", () => {
  test("指したページを、そのブックの物で、範囲 × 倍率の枠に描く。ステージが開いているブックや選択は写らない", () => {
    const { instance, wrap } = setup()
    act(() => instance.actions.openBook("s1", "y"))
    act(() => instance.actions.select("s1", ["l1"]))
    const { container } = render(
      wrap(<ScrapView scrap={{ page: "px", area: { x: 20, y: 30, w: 400, h: 200 }, scale: 0.5 }} />),
    )
    const frame = container.querySelector<HTMLElement>('[data-scrap="shown"]')!
    expect([frame.style.width, frame.style.height]).toEqual(["200px", "100px"])
    expect(frame.querySelector('svg [data-selected="false"]')).not.toBeNull()
    expect(frame.querySelector('[data-selected="true"]')).toBeNull()
    expect(frame.innerHTML).toContain("translate(-20px, -30px)")
  })

  test("指したページが無ければ、枠だけを描く（無い）", () => {
    const { wrap } = setup([Y])
    const { container } = render(
      wrap(<ScrapView scrap={{ page: "nothing", area: { x: 0, y: 0, w: 100, h: 50 }, scale: 1 }} />),
    )
    expect(container.querySelectorAll('[data-scrap="none"]')).toHaveLength(1)
  })

  test("可変ページの中身を右・下へずらしたら、ずらした印刷区画の分だけ先を描く", () => {
    const shiftedBook = {
      ...X,
      id: "g",
      lineup: [{ ...pagesOf(X)[0]!, id: "pg", grows: "all", shift: { x: 1, y: 2 } }],
    }
    const { wrap } = setup([shiftedBook])
    const { container } = render(
      wrap(<ScrapView scrap={{ page: "pg", area: { x: 20, y: 30, w: 400, h: 200 }, scale: 1 }} />),
    )
    // A4 横の紙（1123 × 794）の 1 枚右・2 枚下
    expect(container.innerHTML).toContain(`translate(-${20 + 1123}px, -${30 + 2 * 794}px)`)
  })
})

describe("描く前に測るビュー（printMeasure）が投げたページ", () => {
  // マークダウンのプレゼンテーションの測るビューを投げる物に、印刷区画のビューを、測ったかを書く物に替えたプラグイン（スクラップも測るビューを通るように、scrapView は外す）
  const Boom = () => {
    throw new Error("boom")
  }
  const Sheet = ({ row, measured }: PrintSheetProps) => (
    <p data-sheet={row}>{measured === NOT_MEASURED ? "not measured" : "measured"}</p>
  )
  const plugins = BUILTIN_UI.map(p => {
    const view = (p.ui.presentationViews as Record<string, object> | undefined)?.[MARKDOWN_PRESENTATION.id]
    if (!view) return p
    const changed = { ...view, scrapView: undefined, printMeasure: Boom, printSheet: Sheet }
    return { ...p, ui: { ...p.ui, presentationViews: { [MARKDOWN_PRESENTATION.id]: changed } } }
  }) as unknown as typeof BUILTIN_UI
  const M = testBook("m", "m", [testPage(MARKDOWN, "pm", { text: "# M" })])
  const stopped = `matomezu: a plugin's view stopped: @matomezu/markdown @matomezu/base:print-measure ${MARKDOWN_PRESENTATION.id}: boom`

  test("測るビューだけを止め、測らないページとして 1 枚で描く。並ぶほかのスクラップは描いたまま", () => {
    const { wrap } = setup([M], plugins)
    const area = { x: 0, y: 0, w: 400, h: 200 }
    const { container } = render(
      wrap(
        <>
          <ScrapView scrap={{ page: "pm", area, scale: 1 }} />
          <ScrapView scrap={{ page: "px", area, scale: 1 }} />
        </>,
      ),
    )
    expect(takeStoppedViews()).toEqual([stopped])
    expect(container.querySelectorAll('[data-scrap="shown"]')).toHaveLength(2)
    expect([...container.querySelectorAll("[data-sheet]")].map(e => e.textContent)).toEqual(["not measured"])
  })

  test("描いた広さは、渡されたページの広さを知らせる", () => {
    const { wrap } = setup([M], plugins)
    const told: object[] = []
    const onSize = (size: object) => told.push(size)
    render(wrap(<DrawnSheet page={pagesOf(M)[0]!} size={{ w: 300, h: 200 }} onSize={onSize} />))
    expect(takeStoppedViews()).toEqual([stopped])
    expect(told).toEqual([{ w: 300, h: 200 }])
  })
})
