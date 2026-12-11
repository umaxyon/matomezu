// データの表のバッジ: バッジの列のセルは文字から文字の色を引き（書いていない文字は色なし）、バッジの列は太字と余白のぶん広い
import { expect, test } from "bun:test"
import { textWidth } from "../../../../web/src/plugins/base"
import { badgeOf, PLAIN_BADGE } from "../../../../web/src/plugins/page-types/data/chart/badges"
import { columnWidths, TABLE_LOOK } from "../../../../web/src/plugins/page-types/data/chart/size"
import type { Table } from "../../../../web/src/plugins/page-types/data/dataset/table"

const TABLE: Table = {
  columns: [
    { id: "who", name: "担当", type: "text" },
    { id: "state", name: "状態", type: "text" },
  ],
  rows: [
    { id: "r1", cells: ["佐藤", "順調"] },
    { id: "r2", cells: ["鈴木", "遅れ"] },
  ],
}
const BADGES = { state: { 順調: "success", 遅れ: "@acme/look:late" } }

test("バッジの列は、頭の無い名前を base の色に、書いていない文字を色なしにし、ほかの列はバッジにしない", () => {
  expect(badgeOf(BADGES, "state", "順調")).toBe("@matomezu/base:success")
  expect(badgeOf(BADGES, "state", "遅れ")).toBe("@acme/look:late")
  expect(badgeOf(BADGES, "state", "止まり")).toBe(PLAIN_BADGE)
  expect(badgeOf(BADGES, "who", "順調")).toBeUndefined()
  expect(badgeOf(undefined, "state", "順調")).toBeUndefined()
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
