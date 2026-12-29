// Stop, continue and end a game, wait longer, and mark its settings restored

import { UNDELIVERED_ARGS, z } from "matomezu"
import { kit } from "../kit"
import { after, EXTEND_WAIT_MS } from "./game/peer"
import { GAME, type Game, isActive, NO_GAME } from "./record"
import { endToPeer, relayFrom, relayMove } from "./to-peer"
import { withDeadline, withTurnLetter } from "./turn"

// A letter was undelivered: if it was the letter to the AI whose turn it is, the move to the paired host, or the acceptance, stop the game (keep the reason),
// and if it was a game sent to the paired host, end it (the other side is playing, has not allowed it, cannot be reached, and so on; keep the reason)
export const GAME_UNDELIVERED = kit.defineAction({
  id: "reversi-undelivered",
  title: "take an undelivered letter",
  aiDescription: "Stops the game when a letter of it did not arrive.",
  target: GAME.id,
  receives: "undelivered",
  args: UNDELIVERED_ARGS,
  run: (now, args) => {
    if (now === "none") return NO_GAME
    if (now.status === "awaiting-peer" && args.envelope === now.waiting)
      return {
        next: {
          ...now,
          status: "ended",
          endReason: args.detail ?? args.reason,
          waiting: undefined,
          waitUntil: undefined,
        },
        result: {},
      }
    if (now.status !== "playing")
      return { declined: "The game is not being played, and the letter is not the one it waits for." }
    // The acceptance did not arrive (the sender is no longer waiting, or cannot be reached): the game does not start
    // If the other side refused, the other side had stopped waiting to accept (peer-cancelled)
    if (args.envelope === now.acceptSent?.envelope) {
      const endReason = args.reason === "declined" ? "peer-cancelled" : (args.detail ?? args.reason)
      return { next: { ...now, status: "ended", endReason, waiting: undefined, waitUntil: undefined }, result: {} }
    }
    if (args.envelope === now.waiting || args.envelope === now.relay?.envelope)
      return {
        next: { ...now, status: "stopped", stopped: args.reason, waiting: undefined, waitUntil: undefined },
        result: {},
      }
    return { declined: "The letter is not one the game waits for." }
  },
})

// Continue a stopped game: if the move to the paired host was undelivered, send the same move again; if the letter to this host's AI of the turn, send it again with the current board
// (the user becomes the sender, and the AI rally count starts over)
export const GAME_RESUME = kit.defineAction({
  id: "reversi-resume",
  title: "resume the game",
  aiDescription: "The user resumes a stopped game: the letter that did not arrive is sent again.",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "stopped") return { declined: "The game is not stopped." }
    const playing: Game = { ...now, status: "playing", stopped: undefined }
    const r = now.relay
    if (r && now.peer?.game && r.n === now.moves.length) {
      const envelope = ctx.newId()
      const again = relayFrom(playing, relayMove(now.peer.hostId, now.peer.game, envelope, r.n, r))
      return {
        next: { ...withDeadline(playing, ctx.now), relay: { ...r, envelope } },
        result: { game: now.id },
        payloads: [again],
      }
    }
    const { next, payloads } = withTurnLetter(playing, () => ctx.newId(), ctx.now)
    return { next, result: { game: next.id }, payloads }
  },
})

// Quit a game (the waiting reply becomes stale). In a game with the paired host, send the end to the other side too (reason: no-response if it quit for no response, cancelled if it quit while waiting to accept).
// While waiting to accept, the id of the other side's copy is not yet known, so it is not sent; when the other side accepts, this side's receiver refuses with "not waiting", and the other side's copy ends too
export const GAME_END = kit.defineAction({
  id: "reversi-end",
  title: "end the game",
  aiDescription:
    "End the reversi game (a reply to its letter is refused afterwards; the paired host of the game is told too).",
  target: GAME.id,
  args: z.strictObject({ reason: z.enum(["ended", "no-response"]).optional() }),
  run: (now, args) => {
    if (now === "none") return NO_GAME
    const reason = now.status === "awaiting-peer" ? "cancelled" : (args.reason ?? "ended")
    const payloads = isActive(now.status) && now.peer ? endToPeer(now, reason) : []
    return {
      next: {
        ...now,
        status: "ended",
        ...(now.peer ? { endReason: reason } : {}),
        waiting: undefined,
        waitUntil: undefined,
      },
      result: {},
      payloads,
    }
  },
})

// Pressed Yes on "Wait?" when there is no response: extend the deadline by 1 minute (only the user)
export const GAME_WAIT = kit.defineAction({
  id: "reversi-wait",
  title: "wait longer",
  aiDescription: "The user waits one more minute for the other side (the user only).",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return NO_GAME
    if (!now.waitUntil || !isActive(now.status)) return { declined: "The game is not waiting." }
    return { next: { ...now, waitUntil: after(ctx.now, EXTEND_WAIT_MS) }, result: {} }
  },
})

// The settings changed temporarily for the game were restored (done by the same process as the screen restoring the settings; only the user)
export const GAME_RESTORED = kit.defineAction({
  id: "reversi-restored",
  title: "mark the settings restored",
  aiDescription: "Marks that the settings changed for the game were put back (the user's screen does this).",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: now => {
    if (now === "none") return NO_GAME
    if (!now.changed) return { declined: "The game changed no settings." }
    if (now.restored) return { declined: "The settings are restored already." }
    return { next: { ...now, restored: true as const }, result: {} }
  },
})
