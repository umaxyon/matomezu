// データの編集の格子（items/data/grid.ts）の動き: 選んだセルを動かす・端で行を足す・打って入る・F2 で入る・行を挿す・消す

import { expect, test } from "bun:test"
import {
  enterCell,
  type GridState,
  moveDown,
  moveNext,
  selectCell,
  startGrid,
  typed,
  withoutRow,
  withRowAt,
} from "../../../../web/src/plugins/items/data/grid"
import { MAX_ROWS } from "../../../../web/src/plugins/items/data/table"

const grid = (rows = 2): GridState =>
  startGrid(
    "d",
    {
      columns: [
        { name: "a", type: "text" },
        { name: "b", type: "number" },
      ],
      rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, cells: [`t${i}`, `${i}`] })),
    },
    {
      view: "bar",
      x: 0,
      values: [1],
      charts: [undefined],
      label: null,
      bar: "vertical",
      sort: "none",
      sortBy: null,
      crowd: "skip",
      skip: "picked",
      picked: [1],
    },
    { caption: "", rule: false, body: "", captionAlign: "center", bodyAlign: "left", textAt: "top" },
  )

test("選んだセルは表の中に収まり、動くと入っていたセルを決める", () => {
  expect(selectCell(grid(), 5, -1).cell).toEqual({ row: 1, col: 0 })
  const g = typed(grid(), "x")
  expect(g.entered).toBe("typed")
  expect(selectCell(g, 1, 0).entered).toBe("none")
  expect(selectCell(g, 1, 0).draft.rows[0]?.cells[0]).toBe("x")
})

test("打って入ると上書きで、入る前の文字を覚える。F2 は今の文字のまま入る", () => {
  const g = typed(grid(), "x")
  expect([g.draft.rows[0]?.cells[0], g.before, g.changed]).toEqual(["x", "t0", true])
  expect(typed(g, "xy").before).toBe("t0")
  const f2 = enterCell(grid())
  expect([f2.entered, f2.before, f2.changed]).toEqual(["f2", "t0", false])
})

test("Enter は下へ、最後の行では行を足して下へ。Shift+Enter は上へ（上の端では動かない）", () => {
  expect(moveDown(grid(), false).cell).toEqual({ row: 1, col: 0 })
  const added = moveDown(selectCell(grid(), 1, 1), false)
  expect([added.draft.rows.length, added.cell, added.draft.rows[2]?.cells]).toEqual([3, { row: 2, col: 1 }, ["", "0"]])
  expect(moveDown(grid(), true).cell).toEqual({ row: 0, col: 0 })
})

test("Tab は右へ、行の端で次の行の初めへ、最後のセルでは行を足す。Shift+Tab は左へ、行の初めで前の行の端へ", () => {
  expect(moveNext(grid(), false).cell).toEqual({ row: 0, col: 1 })
  expect(moveNext(selectCell(grid(), 0, 1), false).cell).toEqual({ row: 1, col: 0 })
  const added = moveNext(selectCell(grid(), 1, 1), false)
  expect([added.draft.rows.length, added.cell]).toEqual([3, { row: 2, col: 0 }])
  expect(moveNext(selectCell(grid(), 1, 0), true).cell).toEqual({ row: 0, col: 1 })
})

test("行を挿すと選んだセルと印が下がり、消すと詰まる。最後の 1 行は消さず、MAX_ROWS では挿さない", () => {
  const g = withRowAt(selectCell(grid(), 1, 0), 0)
  expect([g.draft.rows.length, g.cell.row, g.axes.picked]).toEqual([3, 2, [2]])
  const r = withoutRow(g, 0)
  expect([r.draft.rows.length, r.cell.row, r.axes.picked]).toEqual([2, 1, [1]])
  expect(withoutRow(grid(1), 0).draft.rows.length).toBe(1)
  const full = grid(MAX_ROWS)
  expect(withRowAt(full, 0)).toBe(full)
  expect(moveDown(selectCell(full, MAX_ROWS - 1, 0), false).cell.row).toBe(MAX_ROWS - 1)
})
