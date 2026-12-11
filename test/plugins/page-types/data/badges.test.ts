// データの表のバッジ: 列ごとにセルの文字から字の色を引き、バッジのセルの列は余白のぶん広い
import { expect, test } from "bun:test"
import { badgeColorOf } from "../../../../web/src/plugins/page-types/data/chart/badges"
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

test("バッジの色は列と文字で引き、頭の無い名前は base の色、ほかの列と合わない文字はバッジにしない", () => {
  expect(badgeColorOf(BADGES, "state", "順調")).toBe("@matomezu/base:success")
  expect(badgeColorOf(BADGES, "state", "遅れ")).toBe("@acme/look:late")
  expect(badgeColorOf(BADGES, "state", "止まり")).toBeUndefined()
  expect(badgeColorOf(BADGES, "who", "順調")).toBeUndefined()
  expect(badgeColorOf(undefined, "state", "順調")).toBeUndefined()
})

test("バッジの列は、バッジの左右の余白のぶん広い", () => {
  const plain = columnWidths(TABLE)
  const badged = columnWidths(TABLE, BADGES)
  expect(badged[0]).toBe(plain[0])
  expect(badged[1]).toBe((plain[1] ?? 0) + 2 * TABLE_LOOK.badgePadX)
})
