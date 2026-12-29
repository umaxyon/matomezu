// reversi: an add-on plugin for reversi played in the control center's content area (a project outside the matomezu repository).
// A game (a record) holds the board, the players and the turn. When it is an AI's turn, it sends that AI the board picture and the places it can put, and puts the disc from the reply (the receiver).
// The rules are functions in game/rules.ts; this file defines the kind of game and the actions. ui.ts ties the views that draw it. It is the engine's entry, so it does not read the views (React)
import { type Payload, UNDELIVERED_ARGS, z } from "matomezu"
import { kit } from "../kit"
import {
  after,
  EXTEND_WAIT_MS,
  FIRST_WAIT_MS,
  type Move,
  otherSide,
  playersSeenFrom,
  RULES_VERSION,
  relayDecision,
} from "./game/peer"
import {
  boardText,
  counts,
  initialBoard,
  legalMoves,
  nextTurn,
  place,
  type Side,
  squareName,
  winnerOf,
} from "./game/rules"

// A player: the user, or the AI of a workroom (the workroom's name; even if the AI in it changes, it sends to the AI of that workroom).
// hostId is held only by a player of another host: the id of that paired host (omitted for a player of this host). There is one paired host per game
const PLAYER = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("user"), hostId: z.string().min(1).optional() }),
  z.strictObject({ kind: z.literal("ai"), workroom: z.string().min(1), hostId: z.string().min(1).optional() }),
])
export type Player = z.infer<typeof PLAYER>

const SIDE = z.union([z.literal(1), z.literal(2)])

const playerName = (p: Player) => {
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

// Why it quit or finished (a game with the paired host): the other side refused, the other side cancelled (quit while waiting to accept), ended for no response, the other side ended, undelivered (the reason)
const END_REASON = z.string().min(1)

// The settings of the paired host changed temporarily for the game (pairedHost is the id of that record). from is the original value, to is the changed value (only the changed items)
const SETTINGS = z.strictObject({
  requests: z.string().min(1).optional(),
  rallyLimit: z.number().int().optional(),
  receiverPayloads: z.string().min(1).optional(),
})
const CHANGED = z.strictObject({ pairedHost: z.string().min(1), from: SETTINGS, to: SETTINGS })
export type Changed = z.infer<typeof CHANGED>

const MOVE = z.strictObject({ x: z.number().int().min(0).max(7), y: z.number().int().min(0).max(7) })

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

const sideName = (side: Side) => (side === 1 ? "1P (X, first)" : "2P (O, second)")

// The player of that disc
export const playerOn = (g: Game, side: Side): Player => (side === 1 ? g.players[0] : g.players[1])

const onTurn = (g: Game): Player => playerOn(g, g.turn)

// The letter to the AI whose turn it is (in English; the board picture, the places it can put, how to reply). The reply goes to game-move-receive, and if it does not arrive, to game-undelivered
function turnLetter(game: Game, id: string): Payload | null {
  const p = onTurn(game)
  if (p.kind !== "ai" || !isHere(p)) return null
  const moves = legalMoves(game.board, game.turn)
  const c = counts(game.board)
  const other = playerOn(game, otherSide(game.turn))
  const text = [
    `Reversi: it is your turn. You play ${sideName(game.turn)} against ${playerName(other)}.`,
    `Stones: X ${c[1]}, O ${c[2]}.${game.last ? ` Last move: ${squareName(game.last.x, game.last.y)}.` : ""}`,
    "",
    boardText(game.board),
    "",
    `Your legal moves: ${moves.map(m => `${squareName(m.x, m.y)} (x=${m.x}, y=${m.y})`).join(", ")}.`,
    "Choose one and reply with send_message replyTo and args {x, y} (x is the column a-h as 0-7, y is the row 1-8 as 0-7). A move that is not legal is refused with the reason; reply again.",
  ].join("\n")
  return {
    id,
    to: { workroom: p.workroom },
    text,
    replyReceiver: { receiver: GAME_MOVE_RECEIVE_ID, on: game.id },
    undelivered: { receiver: GAME_UNDELIVERED_ID, on: game.id },
  }
}

// The deadline when it is not the turn of a user of this host. None if not playing
const withDeadline = (g: Game, now: string): Game => {
  const p = onTurn(g)
  const mine = p.kind === "user" && isHere(p)
  return { ...g, waitUntil: g.status === "playing" && !mine ? after(now, FIRST_WAIT_MS) : undefined }
}

// If the current turn is an AI of this host, send that AI a letter and keep the id of the envelope to wait for in the record (send nothing for other turns). The deadline is set again
function withTurnLetter(game: Game, newId: () => string, now: string): { next: Game; payloads: Payload[] } {
  const p = onTurn(game)
  const timed = withDeadline(game, now)
  if (game.status !== "playing" || p.kind !== "ai" || !isHere(p))
    return { next: { ...timed, waiting: undefined }, payloads: [] }
  const id = newId()
  const letter = turnLetter(game, id)
  return { next: { ...timed, waiting: id }, payloads: letter ? [letter] : [] }
}

// Send a move played by a player of this host to the copy on the paired host (only a game with the paired host). If undelivered, to game-undelivered
function relayOf(game: Game, newId: () => string): { next: Game; payloads: Payload[] } {
  if (!game.peer?.game || !game.last) return { next: game, payloads: [] }
  const envelope = newId()
  const n = game.moves.length
  return {
    next: { ...game, relay: { envelope, n, x: game.last.x, y: game.last.y } },
    payloads: [relayMove(game.peer.hostId, game.peer.game, envelope, n, game.last)],
  }
}

const relayMove = (hostId: string, on: string, id: string, n: number, m: Move): Payload => ({
  id,
  to: { receiver: GAME_RELAY_MOVE_ID, on, hostId },
  args: { n, x: m.x, y: m.y, rules: RULES_VERSION },
  undelivered: { receiver: GAME_UNDELIVERED_ID, on: "" },
})

// The destination of the undelivered result is the game that was sent (on is decided when sending)
const relayFrom = (game: Game, p: Payload): Payload =>
  "undelivered" in p && p.undelivered ? { ...p, undelivered: { ...p.undelivered, on: game.id } } : p

// The game after side puts at (x, y) (the reason text of the refusal if it cannot be put)
function moved(game: Game, x: number, y: number): Game | string {
  const board = place(game.board, game.turn, x, y)
  if (board === null) {
    const moves = legalMoves(game.board, game.turn).map(m => `${squareName(m.x, m.y)} (x=${m.x}, y=${m.y})`)
    return `${squareName(x, y)} is not a legal move. Legal moves: ${moves.join(", ")}.`
  }
  const turn = nextTurn(board, game.turn)
  const base = {
    ...game,
    board,
    last: { x, y },
    moves: [...game.moves, { x, y }],
    waiting: undefined,
    stopped: undefined,
  }
  return turn === "over"
    ? { ...base, status: "over" as const, waitUntil: undefined }
    : { ...base, status: "playing" as const, turn }
}

// After a player of this host puts: send the move to the paired host, and if the next is an AI of this host, send to that AI
function afterLocalMove(after: Game, ctx: { newId(): string; now: string }): { next: Game; payloads: Payload[] } {
  const relayed = relayOf(after, () => ctx.newId())
  const { next, payloads } = withTurnLetter(relayed.next, () => ctx.newId(), ctx.now)
  return { next, payloads: [...relayed.payloads.map(p => relayFrom(next, p)), ...payloads] }
}

// Send the end to the paired host (in a game with the paired host, when the copy on the other side is known)
const endToPeer = (game: Game, reason: string): Payload[] =>
  game.peer?.game
    ? [
        {
          id: `${game.id}-end`,
          to: { receiver: GAME_RELAY_END_ID, on: game.peer.game, hostId: game.peer.hostId },
          args: { reason },
        },
      ]
    : []

// Whether it is a turn the user can put (in a game being played, the turn is a user of this host)
export const usersTurn = (g: Game) => g.status === "playing" && onTurn(g).kind === "user" && isHere(onTurn(g))

// The host of the player who is on the paired host (undefined if none; players of two hosts cannot be chosen)
const peerHostOf = (players: readonly [Player, Player]): string | undefined | "two" => {
  const hosts = new Set(players.flatMap(p => (p.hostId === undefined ? [] : [p.hostId])))
  return hosts.size > 1 ? "two" : [...hosts][0]
}

// Start a game (without on, make a game; with the game on, return that board to the starting board and play again). If 1P is an AI of this host, send that AI the first letter.
// If there is a player of the paired host, send the game to the reversi of the paired host and wait for it to accept (changed is the settings the screen changed temporarily for it)
// The refusal of a game action asked for without naming a game
const NO_GAME = { declined: "Name the game with on.record." }

export const GAME_START = kit.defineAction({
  id: "reversi-start",
  title: "start a game",
  aiDescription:
    "Start a reversi game with the players in args (1P first; each is {kind: user} or {kind: ai, workroom}, with hostId for one of a paired host); on a game, start it again from the first board (a reply to its earlier letter is refused). With a player of a paired host, the game is sent to the reversi of that host and waits until its user accepts. Returns the game's id.",
  target: GAME.id,
  args: z.strictObject({ players: z.tuple([PLAYER, PLAYER]), changed: CHANGED.optional() }),
  run: (now, args, ctx) => {
    // changed is the settings that the screen restores as the user's operation when the game ends, so only a user can pass it
    if (args.changed && ctx.actor.kind !== "user") return { declined: "Only the user passes changed." }
    const host = peerHostOf(args.players)
    if (host === "two") return { declined: "Players of two paired hosts cannot play in one game here." }
    if (now !== "none" && now.peer && isActive(now.status))
      return { declined: "End the game with the paired host first." }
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
      const invite: Payload = {
        id,
        to: { receiver: GAME_INVITE_RECEIVE_ID, hostId: host },
        args: { game: game.id, players: args.players, rules: RULES_VERSION },
        undelivered: { receiver: GAME_UNDELIVERED_ID, on: game.id },
      }
      return {
        next: { ...game, waiting: id, waitUntil: after(ctx.now, FIRST_WAIT_MS) },
        result: { game: game.id },
        payloads: [invite],
      }
    }
    const { next, payloads } = withTurnLetter(game, () => ctx.newId(), ctx.now)
    return { next, result: { game: next.id }, payloads }
  },
})

// Make a game that arrived from the paired host (this host's user accepts it on the screen). Refuse if a game is being played on this host
export const GAME_INVITE_RECEIVE = kit.defineAction({
  id: "reversi-invite-receive",
  title: "receive a game from a paired host",
  aiDescription: "A game sent by the reversi of a paired host (only that reversi sends it).",
  target: GAME.id,
  receives: "messages",
  reads: () => [{ subject: GAME_ID, where: [], keysOnly: true as const }],
  args: z.strictObject({ game: z.string().min(1), players: z.tuple([PLAYER, PLAYER]), rules: z.number().int() }),
  run: (now, args, ctx) => {
    if (now !== "none") return { declined: "This receives a new game: leave on out." }
    const from = ctx.received?.from
    if (!from || from.kind === "matomezu" || from.hostId === undefined)
      return { declined: "Only a paired host sends a game." }
    if (args.rules !== RULES_VERSION) return { declined: "rules" }
    const busy = Object.values(ctx.keys?.[GAME_ID] ?? {}).some(k => isActive(k.status as Status))
    if (busy) return { declined: "busy" }
    const game: Game = {
      id: ctx.newId(),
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
    const accept: Payload = {
      id: ctx.newId(),
      to: { receiver: GAME_RELAY_ACCEPT_ID, on: now.peer.game, hostId: now.peer.hostId },
      args: { game: now.id },
      undelivered: { receiver: GAME_UNDELIVERED_ID, on: now.id },
    }
    const playing: Game = {
      ...now,
      status: "playing",
      acceptSent: { envelope: accept.id as string },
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
  run: now => {
    if (now === "none") return NO_GAME
    if (now.status !== "awaiting-user") return { declined: "The game is not waiting to be accepted." }
    return { next: { ...now, status: "ended", endReason: "ended" }, result: {}, payloads: endToPeer(now, "declined") }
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
    return {
      next: {
        ...now,
        status: "ended",
        endReason: args.reason === "declined" ? "declined" : "peer-ended",
        waiting: undefined,
        waitUntil: undefined,
      },
      result: {},
    }
  },
})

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

// The dialog to choose the players and start (if the previous players are passed, start from where they were chosen)
export const START_DIALOG = kit.defineDialogWith<{ players?: readonly [Player, Player] }>()({
  id: "reversi-start",
  title: "start a game",
})

// The dialog to accept or refuse a game that arrived from the paired host (game is the id of the arrived game)
export const ACCEPT_DIALOG = kit.defineDialogWith<{ game: string }>()({ id: "reversi-accept", title: "A game came" })

const GAME_ID = kit.name("reversi-game")
const GAME_MOVE_RECEIVE_ID = kit.name("reversi-move-receive")
const GAME_INVITE_RECEIVE_ID = kit.name("reversi-invite-receive")
const GAME_RELAY_ACCEPT_ID = kit.name("reversi-relay-accept")
const GAME_RELAY_MOVE_ID = kit.name("reversi-relay-move")
const GAME_RELAY_END_ID = kit.name("reversi-relay-end")
const GAME_UNDELIVERED_ID = kit.name("reversi-undelivered")

// The boards visible in the window now, by the id of each view (a window can show more than one, one in each control center)
export const BOARDS_SHOWN = kit.definePluginStateOf<readonly string[]>()({
  id: "reversi-boards-shown",
  scope: "window",
  default: [],
})

// Reversi definitions (the root index.ts joins them with the other games into one plugin)
export const REVERSI_PARTS = {
  subjects: [GAME],
  actions: [
    GAME_START,
    GAME_INVITE_RECEIVE,
    GAME_ACCEPT,
    GAME_DECLINE,
    GAME_RELAY_ACCEPT,
    GAME_RELAY_MOVE,
    GAME_RELAY_END,
    GAME_PLACE,
    GAME_MOVE_RECEIVE,
    GAME_UNDELIVERED,
    GAME_RESUME,
    GAME_END,
    GAME_WAIT,
    GAME_RESTORED,
  ],
  dialogs: [START_DIALOG, ACCEPT_DIALOG],
  pluginStates: [BOARDS_SHOWN],
}

declare module "matomezu/catalog" {
  interface SubjectTable {
    "@umaxyon/minigames:reversi-game": typeof GAME
  }
  interface ActionTable {
    "@umaxyon/minigames:reversi-start": typeof GAME_START
    "@umaxyon/minigames:reversi-place": typeof GAME_PLACE
    "@umaxyon/minigames:reversi-move-receive": typeof GAME_MOVE_RECEIVE
    "@umaxyon/minigames:reversi-undelivered": typeof GAME_UNDELIVERED
    "@umaxyon/minigames:reversi-resume": typeof GAME_RESUME
    "@umaxyon/minigames:reversi-end": typeof GAME_END
    "@umaxyon/minigames:reversi-invite-receive": typeof GAME_INVITE_RECEIVE
    "@umaxyon/minigames:reversi-accept": typeof GAME_ACCEPT
    "@umaxyon/minigames:reversi-decline": typeof GAME_DECLINE
    "@umaxyon/minigames:reversi-relay-accept": typeof GAME_RELAY_ACCEPT
    "@umaxyon/minigames:reversi-relay-move": typeof GAME_RELAY_MOVE
    "@umaxyon/minigames:reversi-relay-end": typeof GAME_RELAY_END
    "@umaxyon/minigames:reversi-wait": typeof GAME_WAIT
    "@umaxyon/minigames:reversi-restored": typeof GAME_RESTORED
  }
  interface PluginStateTable {
    "@umaxyon/minigames:reversi-boards-shown": typeof BOARDS_SHOWN
  }
  interface DialogTable {
    "@umaxyon/minigames:reversi-start": typeof START_DIALOG
    "@umaxyon/minigames:reversi-accept": typeof ACCEPT_DIALOG
  }
}
