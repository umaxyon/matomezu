// ほかのホストとの対局の決まり（React も matomezu も読まない関数）: 届いた手の扱い・選手の見方の付け替え・待つ締め切り
import type { Side } from "./rules"

// 両方のホストで同じ決まりで打っているかを確かめる版（決まりを変えたら上げる）
export const RULES_VERSION = 1

// 自分の番でない時に待つ時間（最初）と、「待ちますか？」ではいを押した時に延ばす時間（ミリ秒）
export const FIRST_WAIT_MS = 3 * 60 * 1000
export const EXTEND_WAIT_MS = 60 * 1000

export interface Move {
  x: number
  y: number
}

// 届いた手 n 手目（1 から）の扱い: 次の手なら進める（advance）、入れ済みの同じ手なら受け済み（already）、ほかは断る（refuse）
export function relayDecision(moves: readonly Move[], n: number, move: Move): "advance" | "already" | "refuse" {
  if (n === moves.length + 1) return "advance"
  const had = n >= 1 && n <= moves.length ? moves[n - 1] : undefined
  return had && had.x === move.x && had.y === move.y ? "already" : "refuse"
}

// 選手のホストの見方を、送り手のホストから受け手のホストへ付け替える（相手のホストは 1 つだけ）:
// 送り手で hostId の無い選手（送り手のホストの者）は from の者に、hostId のある選手（受け手のホストの者）はこのホストの者にする
export function playersSeenFrom<P extends { hostId?: string }>(players: readonly [P, P], from: string): [P, P] {
  const flip = (p: P): P => {
    if (p.hostId !== undefined) {
      const { hostId: _, ...rest } = p
      return rest as P
    }
    return { ...p, hostId: from }
  }
  return [flip(players[0]), flip(players[1])]
}

// 時刻 at（ISO）から ms 後の時刻（ISO）
export const after = (at: string, ms: number): string => new Date(Date.parse(at) + ms).toISOString()

// 締め切り until を過ぎたか（now も ISO か、ミリ秒）
export const isPast = (until: string, now: number): boolean => Date.parse(until) <= now

export const otherSide = (side: Side): Side => (side === 1 ? 2 : 1)
