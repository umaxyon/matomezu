// A game with the paired host until it starts: it arrives, the user accepts or refuses it, and the paired host accepts

import { z } from "matomezu"
import { kit } from "../kit"
import { playersSeenFrom, RULES_VERSION } from "./game/peer"
import { initialBoard } from "./game/rules"
import { CHANGED, GAME, type Game, isActive, NO_GAME, PLAYER, type Status } from "./record"
import { acceptOf, endToPeer } from "./to-peer"
import { withTurnLetter } from "./turn"

// Make a game that arrived from the paired host (this host's user accepts it on the screen). Refuse if a game is being played on this host.
// The game takes the id of the letter, which the sender knows: the sender can cancel before the acceptance tells it the id of the game here
export const GAME_INVITE_RECEIVE = kit.defineAction({
  id: "reversi-invite-receive",
  title: "receive a game from a paired host",
  aiDescription: "A game sent by the reversi of a paired host (only that reversi sends it).",
  target: GAME.id,
  receives: "messages",
  reads: () => [{ subject: GAME.id, where: [], keysOnly: true as const }],
  args: z.strictObject({ game: z.string().min(1), players: z.tuple([PLAYER, PLAYER]), rules: z.number().int() }),
  run: (now, args, ctx) => {
    if (now !== "none") return { declined: "This receives a new game: leave on out." }
    const { from, envelope } = ctx.received ?? {}
    if (!from || !envelope || from.kind === "matomezu" || from.hostId === undefined)
      return { declined: "Only a paired host sends a game." }
    if (args.rules !== RULES_VERSION) return { declined: "rules" }
    const games = ctx.keys?.[GAME.id] ?? {}
    if (envelope in games) return { declined: "This game came already." }
    const busy = Object.values(games).some(k => isActive(k.status as Status))
    if (busy) return { declined: "busy" }
    const game: Game = {
      id: envelope,
      players: playersSeenFrom(args.players, from.hostId),
      board: initialBoard(),
      turn: 1,
      status: "awaiting-user",
      moves: [],
      startedAt: ctx.now,
      peer: { hostId: from.hostId, game: args.game },
    }
    return { next: game, result: { game: game.id } }
  },
})

// Accept a game that arrived from the paired host (only this host's user; changed is the settings the screen changed temporarily for it).
// Tell the paired host it was accepted, and if 1P is an AI of this host, send that AI the first letter
export const GAME_ACCEPT = kit.defineAction({
  id: "reversi-accept",
  title: "accept a game",
  aiDescription: "The user accepts a game sent by a paired host (the user only).",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({ changed: CHANGED.optional() }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "awaiting-user" || !now.peer?.game)
      return { declined: "The game is not waiting to be accepted." }
    const envelope = ctx.newId()
    const accept = acceptOf(now, now.peer.hostId, now.peer.game, envelope)
    const playing: Game = {
      ...now,
      status: "playing",
      acceptSent: { envelope },
      ...(args.changed ? { changed: args.changed } : {}),
    }
    const { next, payloads } = withTurnLetter(playing, () => ctx.newId(), ctx.now)
    return { next, result: { game: next.id }, payloads: [accept, ...payloads] }
  },
})

// Refuse a game that arrived from the paired host (only this host's user). Tell the paired host it was refused
export const GAME_DECLINE = kit.defineAction({
  id: "reversi-decline",
  title: "decline a game",
  aiDescription: "The user declines a game sent by a paired host (the user only).",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "awaiting-user") return { declined: "The game is not waiting to be accepted." }
    return {
      next: { ...now, status: "ended", endReason: "ended" },
      result: {},
      payloads: endToPeer(now, ctx.newId(), "declined"),
    }
  },
})

// The user of the paired host accepted (only the reversi of the paired host sends this). Start playing, and if 1P is an AI of this host, send that AI the first letter
export const GAME_RELAY_ACCEPT = kit.defineAction({
  id: "reversi-relay-accept",
  title: "take that a paired host accepted",
  aiDescription: "The paired host accepted the game (only its reversi sends this).",
  target: GAME.id,
  receives: "messages",
  args: z.strictObject({ game: z.string().min(1) }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (
      now.status !== "awaiting-peer" ||
      ctx.received?.from.kind === "matomezu" ||
      ctx.received?.from.hostId !== now.peer?.hostId
    )
      return { declined: "This game is not waiting for that host." }
    const playing: Game = {
      ...now,
      status: "playing",
      waiting: undefined,
      peer: { hostId: now.peer?.hostId ?? "", game: args.game },
    }
    const { next, payloads } = withTurnLetter(playing, () => ctx.newId(), ctx.now)
    return { next, result: {}, payloads }
  },
})
