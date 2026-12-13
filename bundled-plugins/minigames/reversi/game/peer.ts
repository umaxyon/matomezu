// Rules for a game with another host (functions that read neither React nor matomezu): handling an arrived move, switching how players are seen, the waiting deadline
import type { Side } from "./rules"

// The version that checks both hosts play by the same rules (raise it when the rules change)
export const RULES_VERSION = 1

// The time to wait when it is not one's own turn (first), and the time added when Yes is pressed on "Wait?" (milliseconds)
export const FIRST_WAIT_MS = 3 * 60 * 1000
export const EXTEND_WAIT_MS = 60 * 1000

export interface Move {
  x: number
  y: number
}

// Handling the arrived move number n (from 1): if it is the next move, advance; if it is the same move already in, it is already accepted (already); otherwise refuse (refuse)
export function relayDecision(moves: readonly Move[], n: number, move: Move): "advance" | "already" | "refuse" {
  if (n === moves.length + 1) return "advance"
  const had = n >= 1 && n <= moves.length ? moves[n - 1] : undefined
  return had && had.x === move.x && had.y === move.y ? "already" : "refuse"
}

// Switch how the players' host is seen from the sender's host to the receiver's host (there is only one paired host):
// a player without hostId on the sender (a player of the sender's host) becomes the one in from, and a player with hostId (a player of the receiver's host) becomes a player of this host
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

// The time ms after time at (ISO)
export const after = (at: string, ms: number): string => new Date(Date.parse(at) + ms).toISOString()

// Whether the deadline until has passed (now is also ISO, or milliseconds)
export const isPast = (until: string, now: number): boolean => Date.parse(until) <= now

export const otherSide = (side: Side): Side => (side === 1 ? 2 : 1)
