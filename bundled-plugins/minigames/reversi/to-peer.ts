// What a game sends to the reversi of the paired host: the invitation, the acceptance, a move and the end.
// The other host can have another version of this pack: its receivers refuse args of another shape
import type { Payload } from "matomezu"
import { type Move, RULES_VERSION } from "./game/peer"
import {
  GAME_INVITE_RECEIVE_ID,
  GAME_RELAY_ACCEPT_ID,
  GAME_RELAY_END_ID,
  GAME_RELAY_MOVE_ID,
  GAME_UNDELIVERED_ID,
} from "./receivers"
import type { Game } from "./record"

// Where the undelivered result of a letter of the game goes
const undelivered = (game: Game) => ({ receiver: GAME_UNDELIVERED_ID, on: game.id })

// Ask the paired host to play the game
export const inviteOf = (game: Game, hostId: string, id: string): Payload => ({
  id,
  to: { receiver: GAME_INVITE_RECEIVE_ID, hostId },
  args: { game: game.id, players: game.players, rules: RULES_VERSION },
  undelivered: undelivered(game),
})

// Tell the paired host that the user accepted its game (on is the id of the game there)
export const acceptOf = (game: Game, hostId: string, on: string, id: string): Payload => ({
  id,
  to: { receiver: GAME_RELAY_ACCEPT_ID, on, hostId },
  args: { game: game.id },
  undelivered: undelivered(game),
})

// Move number n of the game (on is the id of the game on the paired host)
export const moveOf = (game: Game, hostId: string, on: string, id: string, n: number, m: Move): Payload => ({
  id,
  to: { receiver: GAME_RELAY_MOVE_ID, on, hostId },
  args: { n, x: m.x, y: m.y, rules: RULES_VERSION },
  undelivered: undelivered(game),
})

// Send a move played by a player of this host to the copy on the paired host (only a game with the paired host). If undelivered, to reversi-undelivered
export function relayOf(game: Game, newId: () => string): { next: Game; payloads: Payload[] } {
  if (!game.peer?.game || !game.last) return { next: game, payloads: [] }
  const envelope = newId()
  const n = game.moves.length
  return {
    next: { ...game, relay: { envelope, n, x: game.last.x, y: game.last.y } },
    payloads: [moveOf(game, game.peer.hostId, game.peer.game, envelope, n, game.last)],
  }
}

// The id of the copy on the paired host. Until it accepts, that is the id of the invitation: the paired host makes its copy with it (reversi-invite-receive)
const copyOf = (game: Game) => game.peer?.game ?? (game.status === "awaiting-peer" ? game.waiting : undefined)

// Send the end to the paired host (in a game with the paired host).
// With where its undelivered result goes, the game ends here even when the letter cannot be sent (such as to a host that is no longer paired): without it, the whole end would be refused.
// id is new for each end: the paired host does a letter of the same id only once, and a game can start again on the same record
export function endToPeer(game: Game, id: string, reason: string): Payload[] {
  const on = copyOf(game)
  if (!game.peer || on === undefined) return []
  return [
    {
      id,
      to: { receiver: GAME_RELAY_END_ID, on, hostId: game.peer.hostId },
      args: { reason },
      undelivered: undelivered(game),
    },
  ]
}
