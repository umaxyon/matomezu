// The record of a game, and how to read it: the players, the turn and the state
import { z } from "matomezu"
import { kit } from "../kit"
import { counts, type Side } from "./game/rules"

// A player: the user, or the AI of a workroom (the workroom's name; even if the AI in it changes, it sends to the AI of that workroom).
// hostId is held only by a player of another host: the id of that paired host (omitted for a player of this host). There is one paired host per game
export const PLAYER = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("user"), hostId: z.string().min(1).optional() }),
  z.strictObject({ kind: z.literal("ai"), workroom: z.string().min(1), hostId: z.string().min(1).optional() }),
])
export type Player = z.infer<typeof PLAYER>

const SIDE = z.union([z.literal(1), z.literal(2)])

export const playerName = (p: Player) => {
  const who = p.kind === "user" ? "the user" : `the AI of workroom ${p.workroom}`
  return p.hostId === undefined ? who : `${who} of the paired host ${p.hostId}`
}

// Whether it is a player of this host (not of another host)
export const isHere = (p: Player) => p.hostId === undefined

// The state of a game: waiting for the paired host to accept (awaiting-peer), waiting for this host's user to accept (awaiting-user; a game that arrived from the paired host),
// being played (playing), stopped as undelivered (stopped), finished (over), quit (ended)
const STATUS = z.enum(["awaiting-peer", "awaiting-user", "playing", "stopped", "over", "ended"])
export type Status = z.infer<typeof STATUS>
export const isActive = (s: Status) =>
  s === "awaiting-peer" || s === "awaiting-user" || s === "playing" || s === "stopped"
export const ACTIVE_STATUSES = STATUS.options.filter(isActive)

// Why it quit or finished (a game with the paired host): the other side refused, the other side cancelled (quit while waiting to accept), ended for no response, the other side ended, undelivered (the reason)
export const END_REASON = z.string().min(1)

// The settings of the paired host changed temporarily for the game (pairedHost is the id of that record). from is the original value, to is the changed value (only the changed items)
const SETTINGS = z.strictObject({
  requests: z.string().min(1).optional(),
  rallyLimit: z.number().int().optional(),
  receiverPayloads: z.string().min(1).optional(),
})
export const CHANGED = z.strictObject({ pairedHost: z.string().min(1), from: SETTINGS, to: SETTINGS })
export type Changed = z.infer<typeof CHANGED>

export const MOVE = z.strictObject({ x: z.number().int().min(0).max(7), y: z.number().int().min(0).max(7) })

export const GAME = kit.defineSubject({
  id: "reversi-game",
  title: "game",
  aiDescription:
    "A reversi game: players (1P plays first as X, 2P second as O; each is the user or the AI of a workroom, with hostId when it is of a paired host), board (64 characters, row by row from the top left: . empty, 1 for 1P, 2 for 2P), turn (the side to play), status (awaiting-peer while the paired host has not accepted, awaiting-user while the user here has not accepted a game from a paired host, playing, stopped when a letter did not arrive, over, ended), waiting (the id of the letter the AI on turn is to reply to), last (the last move), moves (all moves in order) and peer (the paired host and its copy of the game).",
  record: z.strictObject({
    id: z.string().min(1),
    players: z.tuple([PLAYER, PLAYER]),
    board: z.string().length(64),
    turn: SIDE,
    status: STATUS,
    waiting: z.string().min(1).optional(),
    stopped: z.string().optional(), // why it stopped (the reason of the undelivered result)
    last: MOVE.optional(),
    moves: z.array(MOVE).default([]),
    startedAt: z.string(),
    // The paired host (hostId) and the id of the record of the same game there (not known until it accepts)
    peer: z.strictObject({ hostId: z.string().min(1), game: z.string().min(1).optional() }).optional(),
    relay: z
      .strictObject({
        envelope: z.string().min(1),
        n: z.number().int().min(1),
        x: z.number().int(),
        y: z.number().int(),
      })
      .optional(), // the last move sent to the paired host (sent again by Continue)
    acceptSent: z.strictObject({ envelope: z.string().min(1) }).optional(), // the envelope that told the paired host it was accepted (if undelivered, the game does not start)
    waitUntil: z.string().optional(), // the deadline when it is not one's own turn (when passed, "Wait?")
    endReason: END_REASON.optional(),
    changed: CHANGED.optional(),
    restored: z.literal(true).optional(), // changed has been restored
  }),
  keys: {
    startedAt: { type: "text", of: g => g.startedAt },
    status: { type: "text", of: g => g.status },
  },
  // The one line shown to the AI: players, state, disc counts (newest started first)
  aiBrief: g => {
    const c = counts(g.board)
    return `${playerName(g.players[0])} (X ${c[1]}) vs ${playerName(g.players[1])} (O ${c[2]}), ${g.status}${g.status === "playing" ? `, ${g.turn === 1 ? "X" : "O"} to play` : ""}`
  },
  aiList: { order: { key: "startedAt", dir: "desc" }, limit: 20 },
})
export type Game = z.infer<typeof GAME.record>

// The refusal of a game action asked for without naming a game
export const NO_GAME = { declined: "Name the game with on.record." }

// The player of that disc
export const playerOn = (g: Game, side: Side): Player => (side === 1 ? g.players[0] : g.players[1])

export const onTurn = (g: Game): Player => playerOn(g, g.turn)

// Whether a game with the paired host still goes on (waiting to be accepted, played or stopped): the paired host has a copy that waits, so no other game starts until it ends
export const goesOnWithPeer = (g: Game) => g.peer !== undefined && isActive(g.status)

// Whether it is a turn the user can put (in a game being played, the turn is a user of this host)
export const usersTurn = (g: Game) => g.status === "playing" && onTurn(g).kind === "user" && isHere(onTurn(g))

// The game ended for a reason of the other side or of a letter: it waits for nothing
export const endedFor = (g: Game, endReason: string): Game => ({
  ...g,
  status: "ended",
  endReason,
  waiting: undefined,
  waitUntil: undefined,
})
