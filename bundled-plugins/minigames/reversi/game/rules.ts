// リバーシの決まり: 8×8 の盤に石を置き、挟んだ相手の石を裏返す。React も zod も matomezu も読まない関数で、同じ入力なら同じ結果
// 盤は 64 文字の文字列（左上から行ごと。"." は空き、"1" は 1P〈先手・黒〉の石、"2" は 2P〈後手・白〉の石）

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

// 始めの盤: 中央の 4 マスに 2 つずつ、斜めに並べる（左上と右下が 2P、右上と左下が 1P）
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

// (x, y) に side が置いたときに裏返る石の位置（置けない所なら空）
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

// side が置ける所（左上から行ごとの順）
export function legalMoves(board: string, side: Side): { x: number; y: number }[] {
  const moves: { x: number; y: number }[] = []
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) if (flipsOf(board, side, x, y).length > 0) moves.push({ x, y })
  return moves
}

// side が (x, y) に置いたあとの盤（置けない所なら null）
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

// just の手のあとの番: 相手が置ければ相手、置けなければ（パス）just がもう一度、どちらも置けなければ終局（over）
export function nextTurn(board: string, just: Side): Side | "over" {
  if (legalMoves(board, opponent(just)).length > 0) return opponent(just)
  if (legalMoves(board, just).length > 0) return just
  return "over"
}

// 終局の勝ち（多い方。同じなら draw）
export function winnerOf(board: string): Side | "draw" {
  const c = counts(board)
  return c[1] === c[2] ? "draw" : c[1] > c[2] ? 1 : 2
}

// 列の名前（左から a〜h）と行の名前（上から 1〜8）で、AI に見せるマスの名前（例 d3）
export const squareName = (x: number, y: number) => `${"abcdefgh"[x]}${y + 1}`

// AI に見せる盤の文字の絵（1P は X、2P は O、空きは .。上に列の名前、左に行の名前）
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
