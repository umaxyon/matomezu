// 数字のカード（page-types/data/chart/card.ts）: 出す行、単位、前の行との差の向きと色、差の丸め。描く軸（axes.ts）は表に無い出す行を外す

import { expect, test } from "bun:test"
import { drawnAxes, drawnAxesDiff } from "../../../../web/src/plugins/page-types/data/chart/axes"
import { cardsOf } from "../../../../web/src/plugins/page-types/data/chart/card"
import { type ChartProps, ChartPropsSchema } from "../../../../web/src/plugins/page-types/data/chart/chart"
import type { Table } from "../../../../web/src/plugins/page-types/data/dataset/table"

const TABLE: Table = {
  columns: [
    { id: "w", name: "週", type: "text" },
    { id: "p", name: "進み", type: "number" },
    { id: "l", name: "残り", type: "number" },
    { id: "f", name: "率", type: "number" },
  ],
  rows: [
    { id: "r1", cells: ["11/25", 60, 19, 0.1] },
    { id: "r2", cells: ["12/2", 72, 14, 0.3] },
    { id: "r3", cells: ["12/9", 72, 1234, 0.4] },
  ],
}
const props = (over: Partial<ChartProps>): ChartProps => ChartPropsSchema.parse({ view: "card", ...over })

test("値の列ごとに 1 枚。出す行が無ければ最後の行、単位は空なら出さない", () => {
  const cards = cardsOf(TABLE, props({ series: [{ column: "p", unit: "%" }, { column: "l" }] }))
  expect(cards).toEqual([
    { column: "p", title: "進み", value: "72", unit: "%" },
    { column: "l", title: "残り", value: "1,234" },
  ])
})

test("差は、上がると良い値なら上がって良い、下がると良い値なら上がって悪い。変わらなければ良し悪しなし", () => {
  const p = props({
    cardRow: "r2",
    series: [
      { column: "p", delta: "up-good" },
      { column: "l", delta: "up-good" },
      { column: "f", delta: "down-good" },
    ],
  })
  expect(cardsOf(TABLE, p).map(c => c.delta)).toEqual([
    { trend: "up", good: true, text: "12" },
    { trend: "down", good: false, text: "5" },
    { trend: "up", good: false, text: "0.2" },
  ])
  const flat = cardsOf(TABLE, props({ series: [{ column: "p", delta: "down-good" }] }))
  expect(flat[0]?.delta).toEqual({ trend: "flat", good: null, text: "0" })
})

test("1 行目と、差を出さない系列には差が無い", () => {
  const first = cardsOf(TABLE, props({ cardRow: "r1", series: [{ column: "p", delta: "up-good" }] }))
  expect(first[0]?.delta).toBeUndefined()
  const none = cardsOf(TABLE, props({ series: [{ column: "p", delta: "none" }] }))
  expect(none[0]?.delta).toBeUndefined()
})

test("表に無い出す行は、描く軸から外して最後の行を出し、AI に見せる描いた項目でも外したと分かる", () => {
  const p = props({ cardRow: "gone", series: [{ column: "p" }] })
  expect(drawnAxes(p, TABLE).cardRow).toBeUndefined()
  expect(drawnAxesDiff(p, TABLE)).toMatchObject({ cardRow: null })
  expect(cardsOf(TABLE, drawnAxes(p, TABLE))[0]?.value).toBe("72")
})
