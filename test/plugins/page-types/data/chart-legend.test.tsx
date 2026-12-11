// グラフの凡例: 項目にポインタを乗せている間、その系列（円は切れ）のほかの印と凡例の項目を薄くする（data-dim）。離すと戻す
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { ChartView } from "../../../../web/src/plugins/page-types/data/chart/ChartView"
import { type ChartProps, ChartPropsSchema } from "../../../../web/src/plugins/page-types/data/chart/chart"
import type { Table } from "../../../../web/src/plugins/page-types/data/dataset/table"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"

afterEach(cleanup)

// 月（文字）・売上・目標（数）の表
const TABLE: Table = {
  columns: [
    { id: "m", name: "月", type: "text" },
    { id: "s", name: "売上", type: "number" },
    { id: "g", name: "目標", type: "number" },
  ],
  rows: [
    { id: "r1", cells: ["1月", 12, 15] },
    { id: "r2", cells: ["2月", 30, 20] },
    { id: "r3", cells: ["3月", 22, 25] },
  ],
}

function chart(p: Record<string, unknown>) {
  const props: ChartProps = ChartPropsSchema.parse(p)
  const { container } = render(
    <MatomezuProvider instance={createMatomezu({ plugins: BUILTIN_UI })} layout={DEFAULT_LAYOUT}>
      <ChartView table={TABLE} props={props} size={{ w: 320, h: 240 }} id="d" motion={{ trigger: null, round: 0 }} />
    </MatomezuProvider>,
  )
  const legend = [...container.querySelectorAll("[data-legend] > g")]
  const dimmed = (selector: string) => [...container.querySelectorAll(selector)].map(e => e.hasAttribute("data-dim"))
  return { legend, dimmed }
}

test("レーダー・棒・折れ線: 凡例の項目に乗せると、ほかの系列の印と凡例の項目を薄くし、離すと戻す", () => {
  const radar = chart({ view: "radar", x: "m", series: [{ column: "s" }, { column: "g" }] })
  const areas = "[data-radar] > g"
  expect(radar.dimmed(areas)).toEqual([false, false])
  fireEvent.pointerEnter(radar.legend[1] as Element)
  expect(radar.dimmed(areas)).toEqual([true, false])
  expect(radar.dimmed("[data-legend] > g")).toEqual([true, false])
  fireEvent.pointerLeave(radar.legend[1] as Element)
  expect(radar.dimmed(areas)).toEqual([false, false])
  expect(radar.dimmed("[data-legend] > g")).toEqual([false, false])
  cleanup()
  // 折れ線グラフで、目標だけを棒に
  const mixed = chart({ view: "line", x: "m", series: [{ column: "s" }, { column: "g", chart: "bar" }] })
  fireEvent.pointerEnter(mixed.legend[0] as Element)
  expect(mixed.dimmed("[data-bar]")).toEqual([true, true, true])
  expect(mixed.dimmed("[data-lines] > g")).toEqual([false])
})

test("円: 凡例の項目に乗せると、その切れのほかを薄くする", () => {
  const pie = chart({ view: "pie", x: "m", series: [{ column: "s" }] })
  fireEvent.pointerEnter(pie.legend[0] as Element)
  expect(pie.dimmed("[data-slice]").filter(d => !d).length).toBe(1)
  expect(pie.dimmed("[data-slice]").filter(d => d).length).toBe(2)
})
