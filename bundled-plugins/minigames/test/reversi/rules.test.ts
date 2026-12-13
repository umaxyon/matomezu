// リバーシの決まり（置く・裏返す・パス・終局・枚数）を確かめる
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

// 文字の絵（行ごと 8 文字、. 1 2）から盤を作る
const boardOf = (rows: string[]) => rows.join("")

test("始めの盤は中央に 2 つずつで、1P の置ける所は 4 つ", () => {
  const b = initialBoard()
  expect(counts(b)).toEqual({ 1: 2, 2: 2 })
  expect(legalMoves(b, 1)).toEqual([
    { x: 3, y: 2 },
    { x: 2, y: 3 },
    { x: 5, y: 4 },
    { x: 4, y: 5 },
  ])
})

test("置くと挟んだ石が裏返り、置けない所は null", () => {
  const b = initialBoard()
  const next = place(b, 1, 3, 2)
  expect(next).not.toBeNull()
  expect(cellAt(next as string, 3, 2)).toBe("1")
  expect(cellAt(next as string, 3, 3)).toBe("1")
  expect(counts(next as string)).toEqual({ 1: 4, 2: 1 })
  expect(place(b, 1, 0, 0)).toBeNull()
  expect(place(b, 1, 3, 3)).toBeNull()
})

test("いくつもの向きを一度に裏返す", () => {
  const b = boardOf(["1.1.1...", ".222....", "12.21...", ".222....", "1.1.1...", "........", "........", "........"])
  const next = place(b, 1, 2, 2) as string
  expect(counts(next)).toEqual({ 1: 17, 2: 0 })
})

test("相手が置けなければ同じ側がもう一度（パス）、どちらも置けなければ終局", () => {
  // 2 は置ける所が無く、1 は (2,0) に置ける
  const pass = boardOf(["12......", "........", "........", "........", "........", "........", "........", "........"])
  expect(nextTurn(pass, 1)).toBe(1)
  const over = boardOf(["11111111", ...Array(7).fill("22222222")])
  expect(nextTurn(over, 1)).toBe("over")
  expect(winnerOf(over)).toBe(2)
  expect(winnerOf(boardOf([...Array(4).fill("11111111"), ...Array(4).fill("22222222")]))).toBe("draw")
})

test("AI に見せる盤の絵は、上に列、左に行の名前", () => {
  const lines = boardText(initialBoard()).split("\n")
  expect(lines[0]).toBe("  a b c d e f g h")
  expect(lines[4]).toBe("4 . . . O X . . .")
})
