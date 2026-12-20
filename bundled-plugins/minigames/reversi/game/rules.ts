// Reversi rules: put discs on an 8×8 board and flip the opponent's discs that are sandwiched. Functions that read none of React, zod and matomezu; the same input gives the same result
// The board is a string of 64 characters (row by row from the top left; "." is empty, "1" is a disc of 1P (first, black), "2" is a disc of 2P (second, white))

export const SIZE = 8
export type Side = 1 | 2
export type Cell = "." | "1" | "2"

const DIRECTIONS = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const

export const opponent = (side: Side): Side => (side === 1 ? 2 : 1)
const mark = (side: Side): Cell => (side === 1 ? "1" : "2")
const inside = (x: number, y: number) => x >= 0 && x < SIZE && y >= 0 && y < SIZE

export const cellAt = (board: string, x: number, y: number): Cell => board[y * SIZE + x] as Cell

// The starting board: 2 discs each in the 4 center cells, placed diagonally (2P at top left and bottom right, 1P at top right and bottom left)
export function initialBoard(): string {
  const cells: Cell[] = Array(SIZE * SIZE).fill(".")
  const at = (x: number, y: number, c: Cell) => {
    cells[y * SIZE + x] = c
  }
  at(3, 3, "2")
  at(4, 4, "2")
  at(4, 3, "1")
  at(3, 4, "1")
  return cells.join("")
}

// The positions of discs flipped when side puts at (x, y) (empty if it cannot be put there)
function flipsOf(board: string, side: Side, x: number, y: number): [number, number][] {
  if (!inside(x, y) || cellAt(board, x, y) !== ".") return []
  const own = mark(side)
  const other = mark(opponent(side))
  const flips: [number, number][] = []
  for (const [dx, dy] of DIRECTIONS) {
    const line: [number, number][] = []
    let cx = x + dx
    let cy = y + dy
    while (inside(cx, cy) && cellAt(board, cx, cy) === other) {
      line.push([cx, cy])
      cx += dx
      cy += dy
    }
    if (line.length > 0 && inside(cx, cy) && cellAt(board, cx, cy) === own) flips.push(...line)
  }
  return flips
}

// The places side can put (in order row by row from the top left)
export function legalMoves(board: string, side: Side): { x: number; y: number }[] {
  const moves: { x: number; y: number }[] = []
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) if (flipsOf(board, side, x, y).length > 0) moves.push({ x, y })
  return moves
}

// The board after side puts at (x, y) (null if it cannot be put there)
export function place(board: string, side: Side, x: number, y: number): string | null {
  const flips = flipsOf(board, side, x, y)
  if (flips.length === 0) return null
  const cells = board.split("")
  const own = mark(side)
  cells[y * SIZE + x] = own
  for (const [fx, fy] of flips) cells[fy * SIZE + fx] = own
  return cells.join("")
}

export function counts(board: string): { 1: number; 2: number } {
  let one = 0
  let two = 0
  for (const c of board) {
    if (c === "1") one++
    else if (c === "2") two++
  }
  return { 1: one, 2: two }
}

// The turn after the move just: the opponent if they can put; if not (a pass), just again; if neither can put, the game is over (over)
export function nextTurn(board: string, just: Side): Side | "over" {
  if (legalMoves(board, opponent(just)).length > 0) return opponent(just)
  if (legalMoves(board, just).length > 0) return just
  return "over"
}

// The winner of a finished game (the one with more; draw if equal)
export function winnerOf(board: string): Side | "draw" {
  const c = counts(board)
  return c[1] === c[2] ? "draw" : c[1] > c[2] ? 1 : 2
}

// The names of columns (a to h from the left) and rows (1 to 8 from the top), and the name of a cell shown to the AI (for example d3)
export const squareName = (x: number, y: number) => `${"abcdefgh"[x]}${y + 1}`

// The character picture of the board shown to the AI (X for 1P, O for 2P, . for empty; column names on top and row names on the left)
export function boardText(board: string): string {
  const rows = [`  ${"abcdefgh".split("").join(" ")}`]
  for (let y = 0; y < SIZE; y++) {
    const cells = board
      .slice(y * SIZE, (y + 1) * SIZE)
      .split("")
      .map(c => (c === "1" ? "X" : c === "2" ? "O" : "."))
    rows.push(`${y + 1} ${cells.join(" ")}`)
  }
  return rows.join("\n")
}
