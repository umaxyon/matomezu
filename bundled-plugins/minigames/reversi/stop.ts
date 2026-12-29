// Stop, continue and end a game, wait longer, and mark its settings restored

import { UNDELIVERED_ARGS, z } from "matomezu"
import { kit } from "../kit"
import { after, EXTEND_WAIT_MS } from "./game/peer"
import { endedFor, GAME, type Game, isActive, NO_GAME } from "./record"
import { endToPeer, moveOf } from "./to-peer"
import { withTurnLetter } from "./turn"

// A letter was undelivered: if it was the letter to the AI whose turn it is or the move to the paired host, stop the game (keep the reason),
// and if it was a game sent to the paired host or the acceptance, end it (the other side is playing, has not allowed it, cannot be reached, and so on; keep the reason)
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
      return { next: endedFor(now, args.detail ?? args.reason), result: {} }
    // The end did not reach the paired host: the game has ended here all the same
    if (now.status === "ended") return { next: now, result: {} }
    if (now.status !== "playing")
      return { declined: "The game is not being played, and the letter is not the one it waits for." }
    // The acceptance did not arrive (the sender is no longer waiting, or cannot be reached): the game does not start
    // If the other side refused, the other side had stopped waiting to accept (peer-cancelled)
    if (args.envelope === now.acceptSent?.envelope) {
      const endReason = args.reason === "declined" ? "peer-cancelled" : (args.detail ?? args.reason)
      return { next: endedFor(now, endReason), result: {} }
    }
    if (args.envelope === now.waiting || args.envelope === now.relay?.envelope)
      return {
        next: { ...now, status: "stopped", stopped: args.reason, waiting: undefined, waitUntil: undefined },
        result: {},
      }
    return { declined: "The letter is not one the game waits for." }
  },
})

// Continue a stopped game: if the last move is this host's, send it to the paired host again (a copy that has it already takes it as done), and if the turn is an AI of this host, send that AI the letter again with the current board.
// Both can be needed: after a pass, the move and the letter of the next turn go out together
// (the user becomes the sender, and the AI rally count starts over)
export const GAME_RESUME = kit.defineAction({
  id: "reversi-resume",
  title: "resume the game",
  aiDescription:
    "The user resumes a stopped game: the last move goes to the paired host again, and the letter to the AI on turn too.",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "stopped") return { declined: "The game is not stopped." }
    const playing: Game = { ...now, status: "playing", stopped: undefined }
    const { next, payloads } = withTurnLetter(playing, () => ctx.newId(), ctx.now)
    const r = now.relay
    if (r && now.peer?.game && r.n === now.moves.length) {
      const envelope = ctx.newId()
      const again = moveOf(playing, now.peer.hostId, now.peer.game, envelope, r.n, r)
      return {
        next: { ...next, relay: { ...r, envelope } },
        result: { game: now.id },
        payloads: [again, ...payloads],
      }
    }
    return { next, result: { game: next.id }, payloads }
  },
})

// Quit a game (the waiting reply becomes stale). In a game with the paired host, send the end to the other side too (reason: no-response if it quit for no response, cancelled if it quit while waiting to accept).
// If the other side cannot take the cancellation (such as an older version), it can still accept: this side's receiver then refuses with "not waiting", and the other side's copy ends too
export const GAME_END = kit.defineAction({
  id: "reversi-end",
  title: "end the game",
  aiDescription:
    "End the reversi game (a reply to its letter is refused afterwards; the paired host of the game is told too).",
  target: GAME.id,
  args: z.strictObject({ reason: z.enum(["ended", "no-response"]).optional() }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    const reason = now.status === "awaiting-peer" ? "cancelled" : (args.reason ?? "ended")
    const payloads = isActive(now.status) && now.peer ? endToPeer(now, ctx.newId(), reason) : []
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
