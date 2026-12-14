// Tests reversi rules (put, flip, pass, game over, disc counts)
import { expect, test } from "bun:test"
import {
  boardText,
  cellAt,
  counts,
  initialBoard,
  legalMoves,
  nextTurn,
  place,
  winnerOf,
} from "../../reversi/game/rules"

// Make a board from a character picture (8 characters per row; . 1 2)
const boardOf = (rows: string[]) => rows.join("")

test("the starting board has 2 discs each at the center, and 1P has 4 places to put", () => {
  const b = initialBoard()
  expect(counts(b)).toEqual({ 1: 2, 2: 2 })
  expect(legalMoves(b, 1)).toEqual([
    { x: 3, y: 2 },
    { x: 2, y: 3 },
    { x: 5, y: 4 },
    { x: 4, y: 5 },
  ])
})

test("putting flips the sandwiched discs, and null for a place that cannot be put", () => {
  const b = initialBoard()
  const next = place(b, 1, 3, 2)
  expect(next).not.toBeNull()
  expect(cellAt(next as string, 3, 2)).toBe("1")
  expect(cellAt(next as string, 3, 3)).toBe("1")
  expect(counts(next as string)).toEqual({ 1: 4, 2: 1 })
  expect(place(b, 1, 0, 0)).toBeNull()
  expect(place(b, 1, 3, 3)).toBeNull()
})

test("flips in several directions at once", () => {
  const b = boardOf(["1.1.1...", ".222....", "12.21...", ".222....", "1.1.1...", "........", "........", "........"])
  const next = place(b, 1, 2, 2) as string
  expect(counts(next)).toEqual({ 1: 17, 2: 0 })
})

test("if the opponent cannot put, the same side goes again (pass); if neither can put, the game is over", () => {
  // 2 has no place to put, and 1 can put at (2,0)
  const pass = boardOf(["12......", "........", "........", "........", "........", "........", "........", "........"])
  expect(nextTurn(pass, 1)).toBe(1)
  const over = boardOf(["11111111", ...Array(7).fill("22222222")])
  expect(nextTurn(over, 1)).toBe("over")
  expect(winnerOf(over)).toBe(2)
  expect(winnerOf(boardOf([...Array(4).fill("11111111"), ...Array(4).fill("22222222")]))).toBe("draw")
})

test("the board picture shown to the AI has column names on top and row names on the left", () => {
  const lines = boardText(initialBoard()).split("\n")
  expect(lines[0]).toBe("  a b c d e f g h")
  expect(lines[4]).toBe("4 . . . O X . . .")
})
