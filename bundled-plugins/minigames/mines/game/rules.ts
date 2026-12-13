// Mines rules (functions that read neither React, zod nor matomezu): difficulty, deciding the mines from a seed, open, flag, win or loss.
// The board is a string of 1 character per cell (row by row from the top left): . not opened, F flag, 0 to 8 opened (the number of mines around), * a mine that was hit
// The ratio of mines for each difficulty (of the number of cells). The screen decides the board size by the count that fits the place, and the number of mines comes from this ratio
export const DENSITY = { beginner: 10 / 81, intermediate: 40 / 256, expert: 99 / 480 } as const
export type Level = keyof typeof DENSITY

// The number of mines for difficulty level on a w×h board (the first cell to open and the 9 cells around it are left free)
export const minesFor = (level: Level, w: number, h: number): number =>
  Math.min(w * h - 9, Math.max(1, Math.round(w * h * DENSITY[level])))

export const HIDDEN = "."
export const FLAG = "F"
export const BOOM = "*"

export interface Board {
  w: number
  h: number
  count: number // the number of mines
  cells: string // what is visible
  mines?: readonly number[] // the cells with mines (y * w + x); not decided until the first open
}

export const newBoard = (w: number, h: number, count: number): Board => ({ w, h, count, cells: HIDDEN.repeat(w * h) })

const inside = (b: Board, x: number, y: number) => x >= 0 && y >= 0 && x < b.w && y < b.h

// The 8 cells around (only inside the board)
export function neighbors(b: Board, i: number): number[] {
  const x = i % b.w
  const y = Math.floor(i / b.w)
  const out: number[] = []
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      if ((dx !== 0 || dy !== 0) && inside(b, x + dx, y + dy)) out.push((y + dy) * b.w + x + dx)
  return out
}

// Random numbers decided by a seed (mulberry32). The same seed gives the same sequence
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Place mines from the seed, excluding the first opened cell and its surroundings (if there is not enough room around, exclude only the first cell)
export function placeMines(b: Board, first: number, seed: number): number[] {
  const around = new Set([first, ...neighbors(b, first)])
  const all = Array.from({ length: b.w * b.h }, (_, i) => i)
  const roomy = all.filter(i => !around.has(i))
  const candidates = roomy.length >= b.count ? roomy : all.filter(i => i !== first)
  const next = random(seed)
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[candidates[i], candidates[j]] = [candidates[j] ?? 0, candidates[i] ?? 0]
  }
  return candidates.slice(0, b.count).sort((p, q) => p - q)
}

const minesAround = (b: Board, mines: ReadonlySet<number>, i: number) =>
  neighbors(b, i).filter(n => mines.has(n)).length

export type OpenResult = { board: Board; outcome: "playing" | "won" | "lost" } | string

// Open. On an opened number cell, if the number of flags around equals the number, open the unopened cells around. Opening a mine is a loss; opening all the cells without mines is a win.
// If it cannot be opened, return a refusal text
export function open(b: Board, x: number, y: number, seed: number): OpenResult {
  if (!inside(b, x, y)) return "That square is outside the board."
  const i = y * b.w + x
  const c = b.cells.charAt(i)
  if (c === FLAG) return "That square has a flag. Take the flag first."
  const mines = new Set(b.mines ?? placeMines(b, i, seed))
  const cells = b.cells.split("")
  let targets: number[]
  if (c === HIDDEN) targets = [i]
  else {
    const n = Number(c)
    const around = neighbors(b, i)
    if (around.filter(a => cells[a] === FLAG).length !== n) return "That square is open already."
    targets = around.filter(a => cells[a] === HIDDEN)
    if (targets.length === 0) return "That square is open already."
  }
  let lost = false
  const queue = [...targets]
  for (let j = queue.pop(); j !== undefined; j = queue.pop()) {
    if (cells[j] !== HIDDEN) continue
    if (mines.has(j)) {
      cells[j] = BOOM
      lost = true
      continue
    }
    const n = minesAround(b, mines, j)
    cells[j] = String(n)
    if (n === 0) queue.push(...neighbors(b, j).filter(a => cells[a] === HIDDEN))
  }
  const board: Board = { ...b, cells: cells.join(""), mines: [...mines].sort((p, q) => p - q) }
  if (lost) return { board, outcome: "lost" }
  const closed = cells.filter(ch => ch === HIDDEN || ch === FLAG).length
  return { board, outcome: closed === b.count ? "won" : "playing" }
}

// Put or take a flag (only on unopened cells)
export function flag(b: Board, x: number, y: number): Board | string {
  if (!inside(b, x, y)) return "That square is outside the board."
  const i = y * b.w + x
  const c = b.cells.charAt(i)
  if (c !== HIDDEN && c !== FLAG) return "That square is open already."
  return { ...b, cells: b.cells.slice(0, i) + (c === FLAG ? HIDDEN : FLAG) + b.cells.slice(i + 1) }
}

// The number of mines left (mines minus flags; it does not stop at 0)
export const minesLeft = (b: Board) => b.count - b.cells.split("").filter(c => c === FLAG).length

// The character picture of the board shown to the AI (only what is visible; the positions of mines are not shown). Column numbers on top and row numbers on the left (both from 0)
export function boardText(b: Board): string {
  const col = (x: number) => String(x % 10)
  const head = `   ${Array.from({ length: b.w }, (_, x) => col(x)).join("")}`
  const rows = Array.from(
    { length: b.h },
    (_, y) => `${String(y).padStart(2, " ")} ${b.cells.slice(y * b.w, (y + 1) * b.w)}`,
  )
  return [head, ...rows].join("\n")
}
