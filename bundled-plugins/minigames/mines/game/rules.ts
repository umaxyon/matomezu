// 地雷さがしの決まり（React も zod も matomezu も読まない関数）: 難しさ・種から地雷を決める・開ける・旗・勝ち負け。
// 盤の様子は 1 マス 1 字の文字列（左上から行ごと）: . 開けていない、F 旗、0〜8 開けた（まわりの地雷の数）、* 踏んだ地雷
// 難しさごとの地雷の割合（マスの数のうち）。盤の大きさは出す場所に入る数で画面が決め、地雷の数はこの割合から出す
export const DENSITY = { beginner: 10 / 81, intermediate: 40 / 256, expert: 99 / 480 } as const
export type Level = keyof typeof DENSITY

// w×h の盤の、難しさ level の地雷の数（最初に開けるマスとそのまわりの 9 マスは残す）
export const minesFor = (level: Level, w: number, h: number): number =>
  Math.min(w * h - 9, Math.max(1, Math.round(w * h * DENSITY[level])))

export const HIDDEN = "."
export const FLAG = "F"
export const BOOM = "*"

export interface Board {
  w: number
  h: number
  count: number // 地雷の数
  cells: string // 見えている様子
  mines?: readonly number[] // 地雷のマス（y * w + x）。最初に開けるまで決めない
}

export const newBoard = (w: number, h: number, count: number): Board => ({ w, h, count, cells: HIDDEN.repeat(w * h) })

const inside = (b: Board, x: number, y: number) => x >= 0 && y >= 0 && x < b.w && y < b.h

// まわりの 8 マス（盤の中だけ）
export function neighbors(b: Board, i: number): number[] {
  const x = i % b.w
  const y = Math.floor(i / b.w)
  const out: number[] = []
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      if ((dx !== 0 || dy !== 0) && inside(b, x + dx, y + dy)) out.push((y + dy) * b.w + x + dx)
  return out
}

// 種から決まる乱数（mulberry32）。同じ種なら同じ並び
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

// 最初に開けたマスとそのまわりを除いて、種から地雷を置く（まわりに置き場が足りなければ、最初のマスだけ除く）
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

// 開ける。開けた数のマスで、まわりの旗の数が数と同じなら、まわりの開けていないマスを開ける。地雷を開ければ負け、地雷でないマスを全部開ければ勝ち。
// 開けられない時は断りの文を返す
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

// 旗を立てる・取る（開けていないマスだけ）
export function flag(b: Board, x: number, y: number): Board | string {
  if (!inside(b, x, y)) return "That square is outside the board."
  const i = y * b.w + x
  const c = b.cells.charAt(i)
  if (c !== HIDDEN && c !== FLAG) return "That square is open already."
  return { ...b, cells: b.cells.slice(0, i) + (c === FLAG ? HIDDEN : FLAG) + b.cells.slice(i + 1) }
}

// 残りの地雷の数（地雷の数 - 旗の数。下は 0 で止めない）
export const minesLeft = (b: Board) => b.count - b.cells.split("").filter(c => c === FLAG).length

// AI に見せる盤の文字の絵（見えている様子だけ。地雷の位置は出さない）。上に列の番号、左に行の番号（どちらも 0 から）
export function boardText(b: Board): string {
  const col = (x: number) => String(x % 10)
  const head = `   ${Array.from({ length: b.w }, (_, x) => col(x)).join("")}`
  const rows = Array.from(
    { length: b.h },
    (_, y) => `${String(y).padStart(2, " ")} ${b.cells.slice(y * b.w, (y + 1) * b.w)}`,
  )
  return [head, ...rows].join("\n")
}
