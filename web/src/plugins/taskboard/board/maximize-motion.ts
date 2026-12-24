// 最大化・元に戻すで動いている間の様子（どれも純粋な関数）: どのレーンの大きさを切り替えたかと、動く間に中身を描かないチケットカード
import { NO_STATE } from "../../../plugin-api"
import type { Maximized } from "./maximize"

export interface MaximizeMotion {
  seq: number // 切り替えるたびに増える（動く途中でもう一度押すと、終わりを待ち直す）
  maximized: Maximized | typeof NO_STATE // 今の最大化
  moving: boolean
  lanes: readonly string[] // この動きで最大化した・元に戻したレーン（laneInMotion）
}

export const laneInMotion = (board: string, lane: string): string => `${board}/${lane}`

const placeOf = (m: Maximized | typeof NO_STATE): string => (m === NO_STATE ? "" : laneInMotion(m.board, m.lane ?? ""))
const lanesOf = (m: Maximized | typeof NO_STATE): readonly string[] =>
  m === NO_STATE || m.lane === undefined ? [] : [laneInMotion(m.board, m.lane)]

export const stillAt = (maximized: Maximized | typeof NO_STATE): MaximizeMotion => ({
  seq: 0,
  maximized,
  moving: false,
  lanes: [],
})

// 最大化が next に替わったあとの様子（最大化している所が同じなら、now のまま）。動く途中で替わったら、先に切り替えたレーンも残す
export function movedTo(now: MaximizeMotion, next: Maximized | typeof NO_STATE): MaximizeMotion {
  if (placeOf(now.maximized) === placeOf(next)) return now
  const lanes = new Set([...now.lanes, ...lanesOf(now.maximized), ...lanesOf(next)])
  return { seq: now.seq + 1, maximized: next, moving: true, lanes: [...lanes] }
}

// 切り替え seq のレーンの広がり（縮み）が終わったあとの様子（ほかのタスクボードは、まだ動いている）
export const lanesSettledAt = (now: MaximizeMotion, seq: number): MaximizeMotion =>
  now.seq === seq && now.lanes.length > 0 ? { ...now, lanes: [] } : now

// 切り替え seq の動きが全部終わったあとの様子（そのあとにまた切り替えていたら、now のまま）
export const settledAt = (now: MaximizeMotion, seq: number): MaximizeMotion =>
  now.seq === seq && now.moving ? { ...now, moving: false, lanes: [] } : now

export interface Span {
  top: number
  bottom: number
}

// 休ませる印 resting（並びの順）から、続けて休ませるカードのまとまり（はじめと終わりの番号）を作る
export function runsOf(resting: readonly boolean[]): readonly { first: number; last: number }[] {
  const runs: { first: number; last: number }[] = []
  resting.forEach((rest, i) => {
    const run = runs.at(-1)
    if (!rest) return
    if (run && run.last === i - 1) run.last = i
    else runs.push({ first: i, last: i })
  })
  return runs
}

// 動く間に見えることのないチケットカードか: 並びの見える所 view から、上下に room より離れている（動く間に、レーンは room までは伸びうる）
export const outOfReach = (card: Span, view: Span, room: number): boolean =>
  card.bottom < view.top - room || card.top > view.bottom + room
