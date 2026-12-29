// What the paired host sends for a game: its moves and the end

import { z } from "matomezu"
import { kit } from "../kit"
import { RULES_VERSION, relayDecision } from "./game/peer"
import { END_REASON, endedFor, GAME, isActive, isHere, NO_GAME, onTurn } from "./record"
import { moved, withTurnLetter } from "./turn"

// A move played on the paired host (only the reversi of the paired host sends this). n is the move number (from 1): if it is the next move, put it; if it is the same move already in, it is already accepted; otherwise refuse.
// If the next is an AI of this host, send that AI a letter
export const GAME_RELAY_MOVE = kit.defineAction({
  id: "reversi-relay-move",
  title: "take a move from a paired host",
  aiDescription: "A move made on the paired host's copy of the game (only its reversi sends this).",
  target: GAME.id,
  receives: "messages",
  args: z.strictObject({
    n: z.number().int().min(1),
    x: z.number().int().min(0).max(7),
    y: z.number().int().min(0).max(7),
    rules: z.number().int(),
  }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    const from = ctx.received?.from
    if (!from || from.kind === "matomezu" || from.hostId === undefined || from.hostId !== now.peer?.hostId)
      return { declined: "Only the paired host of this game sends its moves." }
    if (args.rules !== RULES_VERSION) return { declined: "rules" }
    if (now.status !== "playing" && now.status !== "stopped") return { declined: "The game is not being played." }
    const decision = relayDecision(now.moves, args.n, args)
    if (decision === "already") return { next: now, result: { already: true } }
    if (decision === "refuse" || isHere(onTurn(now))) return { declined: "That is not the next move of this game." }
    const after = moved({ ...now, status: "playing" }, args.x, args.y)
    if (typeof after === "string") return { declined: after }
    const { next, payloads } = withTurnLetter(after, () => ctx.newId(), ctx.now)
    return { next, result: { already: false }, payloads }
  },
})

// Why the game ended, seen from this host, by the reason the paired host sends (for any other reason, the paired host ended it)
const PEER_END: Readonly<Record<string, string>> = { declined: "declined", cancelled: "peer-cancelled" }

// The paired host ended, refused or cancelled the game (only the reversi of the paired host sends this)
export const GAME_RELAY_END = kit.defineAction({
  id: "reversi-relay-end",
  title: "take that a paired host ended the game",
  aiDescription: "The paired host ended, declined or cancelled the game (only its reversi sends this).",
  target: GAME.id,
  receives: "messages",
  args: z.strictObject({ reason: END_REASON }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (ctx.received?.from.kind === "matomezu" || ctx.received?.from.hostId !== now.peer?.hostId)
      return { declined: "Only the paired host of this game ends it." }
    if (!isActive(now.status)) return { next: now, result: {} }
    return { next: endedFor(now, PEER_END[args.reason] ?? "peer-ended"), result: {} }
  },
})
