// Mines rules: mines decided from a seed, none around the first cell, opening spreads, flags, opening around a number cell, win or loss
import { expect, test } from "bun:test"
import { BOOM, type Board, boardText, flag, minesFor, minesLeft, open, placeMines } from "../../mines/game/rules"
import { newBoard } from "./board"

const small = (cells: string, mines: number[], w = 5): Board => ({
  w,
  h: cells.length / w,
  count: mines.length,
  cells,
  mines,
})

test("the same seed gives the same mines, and none are placed at the first cell or around it", () => {
  const b = newBoard(9, 9, 10)
  const first = 4 * 9 + 4
  const a = placeMines(b, first, 42)
  expect(placeMines(b, first, 42)).toEqual(a)
  expect(placeMines(b, first, 43)).not.toEqual(a)
  expect(a).toHaveLength(10)
  for (const n of [first, 3 * 9 + 3, 3 * 9 + 4, 3 * 9 + 5, 4 * 9 + 3, 4 * 9 + 5, 5 * 9 + 3, 5 * 9 + 4, 5 * 9 + 5])
    expect(a).not.toContain(n)
})

test("the first open decides the mines, and opening spreads from a 0 cell", () => {
  const r = open(newBoard(9, 9, 10), 4, 4, 7)
  if (typeof r === "string") throw new Error(r)
  expect(r.board.mines).toHaveLength(10)
  expect(r.board.cells[4 * 9 + 4]).toBe("0")
  expect(r.board.cells.split("").filter(c => c !== ".").length).toBeGreaterThan(9)
})

test("opening a mine is a loss, and opening all the cells without mines is a win", () => {
  const b = small(".....".repeat(5), [0])
  const lost = open(b, 0, 0, 0)
  expect(typeof lost !== "string" && lost.outcome).toBe("lost")
  expect(typeof lost !== "string" && lost.board.cells[0]).toBe(BOOM)
  const won = open(b, 4, 4, 0)
  expect(typeof won !== "string" && won.outcome).toBe("won")
})

test("a flagged cell is not opened, and a flag can be put or taken only on unopened cells", () => {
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

test("a number cell opens the unopened cells around it when the flags around equal the number", () => {
  // The mine is at the top left. Open (1,1) as a 1, put a flag at (0,0), and open (1,1) again, and the surroundings open
  const b = small(".....".repeat(5), [0])
  const one = { ...b, cells: `${"....."}.1...${".....".repeat(3)}` }
  expect(open(one, 1, 1, 0)).toBe("That square is open already.")
  const f = flag(one, 0, 0)
  if (typeof f === "string") throw new Error(f)
  const r = open(f, 1, 1, 0)
  if (typeof r === "string") throw new Error(r)
  expect(r.outcome).toBe("won")
})

test("the board picture shown to the AI has only what is visible, with column and row numbers", () => {
  const text = boardText(small(".....".repeat(5), [0]))
  expect(text.split("\n")[0]).toBe("   01234")
  expect(text.split("\n")[1]).toBe(" 0 .....")
  expect(text).not.toContain("*")
})

test("the number of mines comes from the difficulty ratio, and the 9 cells around the first are left free", () => {
  expect(minesFor("beginner", 9, 9)).toBe(10)
  expect(minesFor("intermediate", 16, 16)).toBe(40)
  expect(minesFor("expert", 30, 16)).toBe(99)
  expect(minesFor("beginner", 5, 5)).toBe(3)
})
