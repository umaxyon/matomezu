// 届いた試験の次の一手: 届いた試験と、このホストの AI の様子を見て、窓が次に行う事を答える純粋な関数
import { type ArrivedTrial, type NotReady, returnMoveAt, WAIT_MS } from "./request"
import { type Candidate, readinessOf } from "./venue"

const SETTLE_MS = 8_000 // 始められない様子が続いたら返すまでの時間（窓を開いた直後は、参加している AI がまだ届いていない）
const STARTS_MAX = 3 // 始める手を行う回数（超えたら、用意が断られたと返す）

// 窓から見える、届いた試験のまわりの様子
export interface ArrivedSight {
  now: number // 今の時点（ms）
  since: number // 窓が見始めた時点（ms）
  allowed: boolean // 頼んだホストの試験を許しているか
  chosen: Candidate | undefined // 試す AI（その名前のワークルームに居なければ undefined）
  onTrial: boolean // その AI が、ほかの試験の途中か
  starts: number // 始める手を行った回数
}

export type ArrivedMove = { kind: "wait" } | { kind: "start"; chosen: Candidate } | { kind: "return"; why?: NotReady } // why は始められなかった訳（無ければ、返した物をもう一度返すか、あきらめて消す）

export function arrivedMove({ state, arrivedAt }: ArrivedTrial, sight: ArrivedSight): ArrivedMove {
  if (state.kind === "on-trial") return { kind: "wait" }
  if (state.kind === "returning")
    return returnMoveAt(state, new Date(sight.now).toISOString()) === "wait" ? { kind: "wait" } : { kind: "return" }
  if (!sight.allowed) return { kind: "return", why: "not-allowed" }
  if (sight.now - Date.parse(arrivedAt) > WAIT_MS) return { kind: "return", why: "expired" }
  const refuse = (why: NotReady): ArrivedMove =>
    sight.now - sight.since < SETTLE_MS ? { kind: "wait" } : { kind: "return", why }
  const { chosen } = sight
  if (chosen === undefined) return refuse("no-ai")
  if (sight.onTrial) return refuse("on-trial")
  const readiness = readinessOf(chosen)
  if (readiness !== "ready") return refuse(readiness)
  return sight.starts >= STARTS_MAX ? { kind: "return", why: "not-prepared" } : { kind: "start", chosen }
}
