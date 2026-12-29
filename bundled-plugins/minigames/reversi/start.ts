// Start a game

import { z } from "matomezu"
import { kit } from "../kit"
import { after, FIRST_WAIT_MS } from "./game/peer"
import { initialBoard } from "./game/rules"
import { ACTIVE_STATUSES, CHANGED, GAME, type Game, goesOnWithPeer, PLAYER, type Player } from "./record"
import { inviteOf } from "./to-peer"
import { withTurnLetter } from "./turn"

// The host of the player who is on the paired host (undefined if none; players of two hosts cannot be chosen)
const peerHostOf = (players: readonly [Player, Player]): string | undefined | "two" => {
  const hosts = new Set(players.flatMap(p => (p.hostId === undefined ? [] : [p.hostId])))
  return hosts.size > 1 ? "two" : [...hosts][0]
}

// Start a game (without on, make a game; with the game on, return that board to the starting board and play again). If 1P is an AI of this host, send that AI the first letter.
// If there is a player of the paired host, send the game to the reversi of the paired host and wait for it to accept (changed is the settings the screen changed temporarily for it)
export const GAME_START = kit.defineAction({
  id: "reversi-start",
  title: "start a game",
  aiDescription:
    "Start a reversi game with the players in args (1P first; each is {kind: user} or {kind: ai, workroom}, with hostId for one of a paired host); on a game, start it again from the first board (a reply to its earlier letter is refused). With a player of a paired host, the game is sent to the reversi of that host and waits until its user accepts. Refused while a game with a paired host goes on: end that game first. Returns the game's id.",
  target: GAME.id,
  reads: () => ACTIVE_STATUSES.map(status => ({ subject: GAME.id, where: [{ key: "status" as const, eq: status }] })),
  args: z.strictObject({ players: z.tuple([PLAYER, PLAYER]), changed: CHANGED.optional() }),
  run: (now, args, ctx) => {
    // changed is the settings that the screen restores as the user's operation when the game ends, so only a user can pass it
    if (args.changed && ctx.actor.kind !== "user") return { declined: "Only the user passes changed." }
    const host = peerHostOf(args.players)
    if (host === "two") return { declined: "Players of two paired hosts cannot play in one game here." }
    // The board shows one game, and the paired host waits in its copy of the one that goes on
    const going = Object.values(ctx.records?.[GAME.id] ?? {}) as Game[]
    if (going.some(goesOnWithPeer)) return { declined: "End the game with the paired host first." }
    // Starting again on this record would lose the values to restore, and the paired host would keep the wider permission
    if (now !== "none" && now.changed && !now.restored)
      return {
        declined:
          "The settings changed for this game are not put back yet (the user's screen does it). Leave on out to start a new game.",
      }
    const game: Game = {
      id: now === "none" ? ctx.newId() : now.id,
      players: args.players,
      board: initialBoard(),
      turn: 1,
      status: host ? "awaiting-peer" : "playing",
      moves: [],
      startedAt: ctx.now,
      ...(host ? { peer: { hostId: host } } : {}),
      ...(args.changed ? { changed: args.changed } : {}),
    }
    if (host) {
      const id = ctx.newId()
      return {
        next: { ...game, waiting: id, waitUntil: after(ctx.now, FIRST_WAIT_MS) },
        result: { game: game.id },
        payloads: [inviteOf(game, host, id)],
      }
    }
    const { next, payloads } = withTurnLetter(game, () => ctx.newId(), ctx.now)
    return { next, result: { game: next.id }, payloads }
  },
})
