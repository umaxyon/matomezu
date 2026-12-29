// What a game sends to the reversi of the paired host

import type { Payload } from "matomezu"
import { type Move, RULES_VERSION } from "./game/peer"
import { GAME_RELAY_END_ID, GAME_RELAY_MOVE_ID, GAME_UNDELIVERED_ID } from "./receivers"
import type { Game } from "./record"

// Send a move played by a player of this host to the copy on the paired host (only a game with the paired host). If undelivered, to reversi-undelivered
export function relayOf(game: Game, newId: () => string): { next: Game; payloads: Payload[] } {
  if (!game.peer?.game || !game.last) return { next: game, payloads: [] }
  const envelope = newId()
  const n = game.moves.length
  return {
    next: { ...game, relay: { envelope, n, x: game.last.x, y: game.last.y } },
    payloads: [relayMove(game.peer.hostId, game.peer.game, envelope, n, game.last)],
  }
}

export const relayMove = (hostId: string, on: string, id: string, n: number, m: Move): Payload => ({
  id,
  to: { receiver: GAME_RELAY_MOVE_ID, on, hostId },
  args: { n, x: m.x, y: m.y, rules: RULES_VERSION },
  undelivered: { receiver: GAME_UNDELIVERED_ID, on: "" },
})

// The destination of the undelivered result is the game that was sent (on is decided when sending)
export const relayFrom = (game: Game, p: Payload): Payload =>
  "undelivered" in p && p.undelivered ? { ...p, undelivered: { ...p.undelivered, on: game.id } } : p

// Send the end to the paired host (in a game with the paired host, when the copy on the other side is known)
export const endToPeer = (game: Game, reason: string): Payload[] =>
  game.peer?.game
    ? [
        {
          id: `${game.id}-end`,
          to: { receiver: GAME_RELAY_END_ID, on: game.peer.game, hostId: game.peer.hostId },
          args: { reason },
        },
      ]
    : []
