// 最大化・元に戻すで動いている間の様子（どれも純粋な関数）: どのレーンの大きさを切り替えたか
import { NO_STATE } from "../../../plugin-api"
import type { Maximized } from "./maximize"

export interface MaximizeMotion {
  seq: number // 切り替えるたびに増える（動く途中でもう一度押すと、終わりを待ち直す）
  maximized: Maximized | typeof NO_STATE // 今の最大化
  lanes: readonly string[] // この動きで最大化した・元に戻したレーン（laneInMotion）
}

export const laneInMotion = (board: string, lane: string): string => `${board}/${lane}`

const placeOf = (m: Maximized | typeof NO_STATE): string => (m === NO_STATE ? "" : laneInMotion(m.board, m.lane ?? ""))
const lanesOf = (m: Maximized | typeof NO_STATE): readonly string[] =>
  m === NO_STATE || m.lane === undefined ? [] : [laneInMotion(m.board, m.lane)]

export const stillAt = (maximized: Maximized | typeof NO_STATE): MaximizeMotion => ({
  seq: 0,
  maximized,
  lanes: [],
})

// 最大化が next に替わったあとの様子（最大化している所が同じなら、now のまま）。動く途中で替わったら、先に切り替えたレーンも残す
export function movedTo(now: MaximizeMotion, next: Maximized | typeof NO_STATE): MaximizeMotion {
  if (placeOf(now.maximized) === placeOf(next)) return now
  const lanes = new Set([...now.lanes, ...lanesOf(now.maximized), ...lanesOf(next)])
  return { seq: now.seq + 1, maximized: next, lanes: [...lanes] }
}

// レーンの広がり（縮み）が終わったら、折り返しを有効にする。次の動きに移っていたら触らない
export const settledAt = (now: MaximizeMotion, seq: number): MaximizeMotion =>
  now.seq === seq && now.lanes.length > 0 ? { ...now, lanes: [] } : now
