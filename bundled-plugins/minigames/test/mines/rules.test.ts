// 地雷さがしの決まり: 種から決まる地雷・最初のマスのまわりには置かない・広がって開く・旗・数のマスからまわりを開ける・勝ち負け
import { expect, test } from "bun:test"
import {
  BOOM,
  type Board,
  boardText,
  flag,
  minesFor,
  minesLeft,
  newBoard,
  open,
  placeMines,
} from "../../mines/game/rules"

const small = (cells: string, mines: number[], w = 5): Board => ({
  w,
  h: cells.length / w,
  count: mines.length,
  cells,
  mines,
})

test("同じ種なら同じ地雷で、最初のマスとそのまわりには置かない", () => {
  const b = newBoard(9, 9, 10)
  const first = 4 * 9 + 4
  const a = placeMines(b, first, 42)
  expect(placeMines(b, first, 42)).toEqual(a)
  expect(placeMines(b, first, 43)).not.toEqual(a)
  expect(a).toHaveLength(10)
  for (const n of [first, 3 * 9 + 3, 3 * 9 + 4, 3 * 9 + 5, 4 * 9 + 3, 4 * 9 + 5, 5 * 9 + 3, 5 * 9 + 4, 5 * 9 + 5])
    expect(a).not.toContain(n)
})

test("最初に開けると地雷が決まり、0 のマスから広がって開く", () => {
  const r = open(newBoard(9, 9, 10), 4, 4, 7)
  if (typeof r === "string") throw new Error(r)
  expect(r.board.mines).toHaveLength(10)
  expect(r.board.cells[4 * 9 + 4]).toBe("0")
  expect(r.board.cells.split("").filter(c => c !== ".").length).toBeGreaterThan(9)
})

test("地雷を開ければ負け、地雷でないマスを全部開ければ勝ち", () => {
  const b = small(".....".repeat(5), [0])
  const lost = open(b, 0, 0, 0)
  expect(typeof lost !== "string" && lost.outcome).toBe("lost")
  expect(typeof lost !== "string" && lost.board.cells[0]).toBe(BOOM)
  const won = open(b, 4, 4, 0)
  expect(typeof won !== "string" && won.outcome).toBe("won")
})

test("旗のマスは開けず、旗は開けていないマスにだけ立て外しできる", () => {
  const b = small(".....".repeat(5), [0])
  const flagged = flag(b, 0, 0)
  if (typeof flagged === "string") throw new Error(flagged)
  expect(minesLeft(flagged)).toBe(0)
  expect(open(flagged, 0, 0, 0)).toBe("That square has a flag. Take the flag first.")
  const back = flag(flagged, 0, 0)
  expect(typeof back !== "string" && back.cells[0]).toBe(".")
  const opened = open(b, 4, 4, 0)
  if (typeof opened === "string") throw new Error(opened)
  expect(flag(opened.board, 4, 4)).toBe("That square is open already.")
})

test("数のマスは、まわりの旗が数と同じなら、まわりの開けていないマスを開ける", () => {
  // 地雷は左上。(1,1) を 1 と開け、(0,0) に旗を立てて (1,1) を開けると、まわりが開く
  const b = small(".....".repeat(5), [0])
  const one = { ...b, cells: `${"....."}.1...${".....".repeat(3)}` }
  expect(open(one, 1, 1, 0)).toBe("That square is open already.")
  const f = flag(one, 0, 0)
  if (typeof f === "string") throw new Error(f)
  const r = open(f, 1, 1, 0)
  if (typeof r === "string") throw new Error(r)
  expect(r.outcome).toBe("won")
})

test("AI に見せる盤の絵は見えている様子だけで、列と行の番号が付く", () => {
  const text = boardText(small(".....".repeat(5), [0]))
  expect(text.split("\n")[0]).toBe("   01234")
  expect(text.split("\n")[1]).toBe(" 0 .....")
  expect(text).not.toContain("*")
})

test("地雷の数は難しさの割合から出し、最初のまわりの 9 マスは残す", () => {
  expect(minesFor("beginner", 9, 9)).toBe(10)
  expect(minesFor("intermediate", 16, 16)).toBe(40)
  expect(minesFor("expert", 30, 16)).toBe(99)
  expect(minesFor("beginner", 5, 5)).toBe(3)
})
