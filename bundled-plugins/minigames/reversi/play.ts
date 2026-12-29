// A player of this host puts a disc: the user on the board, and an AI by its reply

import type { Payload } from "matomezu"
import { kit } from "../kit"
import { counts, winnerOf } from "./game/rules"
import { GAME, type Game, isHere, MOVE, NO_GAME, onTurn, usersTurn } from "./record"
import { relayFrom, relayOf } from "./to-peer"
import { moved, withTurnLetter } from "./turn"

// After a player of this host puts: send the move to the paired host, and if the next is an AI of this host, send to that AI
function afterLocalMove(after: Game, ctx: { newId(): string; now: string }): { next: Game; payloads: Payload[] } {
  const relayed = relayOf(after, () => ctx.newId())
  const { next, payloads } = withTurnLetter(relayed.next, () => ctx.newId(), ctx.now)
  return { next, payloads: [...relayed.payloads.map(p => relayFrom(next, p)), ...payloads] }
}

// The user puts the disc of the current turn (only when the turn is a user of this host). In a game with the paired host, send the move; if the next is an AI of this host, send that AI a letter
export const GAME_PLACE = kit.defineAction({
  id: "reversi-place",
  title: "place a stone",
  aiDescription: "The user places a stone of the side on turn at {x, y} (the user only, on the user's turn).",
  target: GAME.id,
  userOnly: true,
  args: MOVE,
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (!usersTurn(now)) return { declined: "It is not the user's turn in a game being played." }
    const after = moved(now, args.x, args.y)
    if (typeof after === "string") return { declined: after }
    const { next, payloads } = afterLocalMove(after, ctx)
    return { next, result: { game: next.id }, payloads }
  },
})

// Put the disc of the AI whose turn it is, from the AI's reply (only a reply to the waiting letter). In a game with the paired host, send the move; if the next is also an AI of this host, send that AI a letter
export const GAME_MOVE_RECEIVE = kit.defineAction({
  id: "reversi-move-receive",
  title: "receive a move",
  aiDescription:
    "Your move in a reversi game, as the reply to the letter on your turn: args {x, y} (0-7; x is the column a-h, y is the row 1-8). A move that is not legal is refused with the reason and the legal moves.",
  target: GAME.id,
  receives: "messages",
  args: MOVE,
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    const r = ctx.received
    if (now.status !== "playing" || !r || r.inReplyTo === undefined || r.inReplyTo !== now.waiting)
      return { declined: "This letter is no longer waiting for a move." }
    const p = onTurn(now)
    if (
      p.kind !== "ai" ||
      !isHere(p) ||
      r.from.kind !== "ai" ||
      r.from.hostId !== undefined ||
      r.from.workroom !== p.workroom
    )
      return { declined: "It is not your turn." }
    const after = moved(now, args.x, args.y)
    if (typeof after === "string") return { declined: after }
    const { next, payloads } = afterLocalMove(after, ctx)
    const c = counts(next.board)
    return {
      next,
      result: {
        status: next.status,
        stones: { X: c[1], O: c[2] },
        ...(next.status === "over" ? { winner: winnerOf(next.board) } : {}),
      },
      payloads,
    }
  },
})
