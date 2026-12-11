// データの表のセルのビジュアル: バッジの列のセルは文字から文字の色を引き（書いていない文字は色なし）、バッジの列は太字と余白のぶん広い。
// 星の列は値を 0〜星の数に収めて刻みの近い方に丸め、列の幅は星の列（と値の数）の幅。表に無い列・数でない列の星は描くときに外す
import { expect, test } from "bun:test"
import { starGap, starRowWidth, textWidth } from "../../../../web/src/plugins/base"
import { drawnAxes, drawnAxesDiff } from "../../../../web/src/plugins/page-types/data/chart/axes"
import {
  badgeOf,
  type CellVisuals,
  PLAIN_BADGE,
  starsOf,
  starValue,
} from "../../../../web/src/plugins/page-types/data/chart/cell-visuals"
import { CHART } from "../../../../web/src/plugins/page-types/data/chart/chart"
import { columnWidths, TABLE_LOOK } from "../../../../web/src/plugins/page-types/data/chart/size"
import type { Table } from "../../../../web/src/plugins/page-types/data/dataset/table"

const TABLE: Table = {
  columns: [
    { id: "who", name: "担当", type: "text" },
    { id: "state", name: "状態", type: "text" },
    { id: "score", name: "評価", type: "number" },
  ],
  rows: [
    { id: "r1", cells: ["佐藤", "順調", 4.8] },
    { id: "r2", cells: ["鈴木", "遅れ", 2.3] },
  ],
}
const BADGES: CellVisuals = { state: { visual: "badge", colors: { 順調: "success", 遅れ: "@acme/look:late" } } }
const STARS = (over: Partial<CellVisuals[string]> = {}): CellVisuals => ({
  score: { visual: "stars", max: 5, step: "whole", valueShown: "hidden", ...over } as CellVisuals[string],
})

test("バッジの列は、頭の無い名前を base の色に、書いていない文字を色なしにし、ほかの列はバッジにしない", () => {
  expect(badgeOf(BADGES, "state", "順調")).toBe("@matomezu/base:success")
  expect(badgeOf(BADGES, "state", "遅れ")).toBe("@acme/look:late")
  expect(badgeOf(BADGES, "state", "止まり")).toBe(PLAIN_BADGE)
  expect(badgeOf(BADGES, "who", "順調")).toBeUndefined()
  expect(badgeOf(undefined, "state", "順調")).toBeUndefined()
  expect(badgeOf(STARS(), "score", 3)).toBeUndefined()
})

test("バッジの列の幅は、太字の幅に左右の余白を足して測る", () => {
  const plain = columnWidths(TABLE)
  const badged = columnWidths(TABLE, BADGES)
  expect(badged[0]).toBe(plain[0])
  const widest = Math.max(
    textWidth("状態", TABLE_LOOK.head),
    ...["順調", "遅れ"].map(t => textWidth(t, TABLE_LOOK.badge) + 2 * TABLE_LOOK.badgePadX),
  )
  expect(badged[1]).toBe(Math.ceil(widest) + 2 * TABLE_LOOK.padX + TABLE_LOOK.rule)
})

test("星で描く値は、刻みの近い方に丸め、0〜星の数に収める", () => {
  const whole = { max: 5, step: "whole" as const }
  const half = { max: 5, step: "half" as const }
  expect(starValue(whole, 4.8)).toBe(5)
  expect(starValue(whole, 4.2)).toBe(4)
  expect(starValue(half, 2.3)).toBe(2.5)
  expect(starValue(half, 2.2)).toBe(2)
  expect(starValue(whole, -1)).toBe(0)
  expect(starValue(whole, 9)).toBe(5)
})

test("星の列の幅は星の列の幅で、値の数を出すなら、星の間を空けて一番広い値の幅を足す", () => {
  const col = (w: number) =>
    Math.ceil(Math.max(textWidth("評価", TABLE_LOOK.head), w)) + 2 * TABLE_LOOK.padX + TABLE_LOOK.rule
  const row = starRowWidth(5, TABLE_LOOK.star)
  expect(columnWidths(TABLE, STARS())[2]).toBe(col(row))
  const value = Math.max(textWidth("4.8", TABLE_LOOK.cell), textWidth("2.3", TABLE_LOOK.cell))
  expect(columnWidths(TABLE, STARS({ valueShown: "shown" }))[2]).toBe(col(row + starGap(TABLE_LOOK.star) + value))
})

test("表に無い列・数でない列の星と、表に無い列のバッジは描くときに外し、AI に見せる描いた項目に出す", () => {
  const props = CHART.props.parse({
    view: "table",
    cellVisuals: {
      score: { visual: "stars" },
      who: { visual: "stars" },
      gone: { visual: "badge" },
      state: { visual: "badge", colors: { 順調: "success" } },
    },
  })
  const drawn = drawnAxes(props, TABLE)
  expect(Object.keys(drawn.cellVisuals ?? {})).toEqual(["score", "state"])
  expect(starsOf(drawn.cellVisuals, "score")).toMatchObject({ max: 5, step: "whole", valueShown: "hidden" })
  expect(drawnAxesDiff(props, TABLE)?.cellVisuals).toEqual(drawn.cellVisuals)
  const kept = CHART.props.parse({ view: "table", cellVisuals: { score: { visual: "stars" } } })
  expect(drawnAxesDiff(kept, TABLE)).toBeUndefined()
})
