// Klondike definitions: the table (record kind klondike-game) and the actions start, flip, move, undo, ask for a hint, receive a hint, take an undelivered letter, and quit.
// Flip and move are played with the same actions by the user and the AI. A hint only returns a move; the user decides whether to play it. Hint and undo subtract points
import { type Payload, UNDELIVERED_ARGS, z } from "matomezu"
import { afterUndelivered, asking, HINT_STATE, hintLetter as letter, replyFrom } from "../common/hint"
import { kit } from "../kit"
import { deal, drawStock, move, PILE, POINTS, type Table, tableText, won } from "./game/rules"

const STATUS = z.enum(["playing", "won", "ended"])
const CARDS = z.array(z.number().int().min(0).max(51))
const TABLE = z.strictObject({
  stock: CARDS,
  waste: CARDS,
  foundations: z.array(CARDS).length(4),
  tableau: z.array(z.strictObject({ down: CARDS, up: CARDS })).length(7),
})
const PILE_ARG = z.string().regex(PILE)
const MOVE = { from: PILE_ARG, to: PILE_ARG.optional(), count: z.number().int().min(1).max(13).optional() }
const HINT = z.strictObject({ ...MOVE, reason: z.string().max(500), workroom: z.string().min(1) })
const HISTORY_MAX = 50

const RECORD = z.strictObject({
  id: z.string().min(1),
  draw: z.union([z.literal(1), z.literal(3)]),
  helper: z.string().min(1).optional(), // the workroom to ask for hints (the user chooses it at start; if none, no hints are asked)
  table: TABLE,
  score: z.number().int().min(0),
  moves: z.number().int().min(0),
  history: z.array(z.string()), // previous tables and scores for undo (JSON; the newest is last; not shown to the AI)
  seed: z.number().int(),
  status: STATUS,
  startedAt: z.string(),
  endedAt: z.string().optional(),
  hint: HINT.optional(),
  ...HINT_STATE,
})
export type KlondikeGame = z.infer<typeof RECORD>

export const KLONDIKE_GAME = kit.defineSubject({
  id: "klondike-game",
  title: "klondike game",
  aiDescription:
    "A klondike solitaire game on the content area: draw (cards turned from the stock at a time: 1 or 3), helper (the workroom the user asks for hints), table (piles: stock, the face-down count; waste, the turned cards, top last; f0-f3, the foundations, built up from A in one suit; t0-t6, the columns, each with its face-down count and face-up cards, built down in alternating colors, an empty column takes only a K), score, moves, status (playing, won, ended), hint (the last hint of an AI) and waiting (the id of the letter asking an AI for a hint). Cards are named rank and suit: A 2-10 J Q K and S (owl), H (parakeet), C (sparrow), D (java sparrow); H and D are red. Play with klondike-draw and klondike-move, as the user does.",
  record: RECORD,
  keys: {
    startedAt: { type: "text", of: g => g.startedAt },
    status: { type: "text", of: g => g.status },
  },
  aiBrief: g => `draw ${g.draw}, score ${g.score}, ${g.moves} moves, ${g.status}`,
  // face-down cards, the contents of the stock, the seed and the previous tables are not shown
  aiFull: ({ table, history: _history, seed: _seed, ...rest }) => ({
    ...rest,
    table: {
      stock: table.stock.length,
      waste: table.waste.slice(-3),
      foundations: table.foundations.map(f => f.slice(-1)),
      tableau: table.tableau.map(c => ({ down: c.down.length, up: c.up })),
    },
  }),
  aiList: { order: { key: "startedAt", dir: "desc" }, limit: 20 },
})

const NO_GAME = { declined: "Name the game with on.record." }
const NOT_PLAYING = { declined: "The game is not being played." }

const KLONDIKE_HINT_RECEIVE_ID = kit.name("klondike-hint-receive")
const KLONDIKE_UNDELIVERED_ID = kit.name("klondike-undelivered")

export const KLONDIKE_START = kit.defineAction({
  id: "klondike-start",
  title: "start a klondike game",
  aiDescription:
    "The user starts a klondike game (the user only): draw (1 or 3), helper (the workroom asked for hints) and seed (the cards are dealt from it). On a game, deal it again. Returns the game's id.",
  target: KLONDIKE_GAME.id,
  userOnly: true,
  args: z.strictObject({
    draw: z.union([z.literal(1), z.literal(3)]),
    helper: z.string().min(1).optional(),
    seed: z.number().int(),
  }),
  run: (now, args, ctx) => {
    const game: KlondikeGame = {
      id: now === "none" ? ctx.newId() : now.id,
      draw: args.draw,
      ...(args.helper !== undefined ? { helper: args.helper } : {}),
      table: deal(args.seed),
      score: 0,
      moves: 0,
      history: [],
      seed: args.seed,
      status: "playing",
      startedAt: ctx.now,
    }
    return { next: game, result: { game: game.id } }
  },
})

// The table after a move: remember the previous table, add to the score and moves, and clear the hint. If the foundations are complete, it is a win
function afterPlay(g: KlondikeGame, table: Table, points: number, now: string): KlondikeGame {
  const history = [...g.history, JSON.stringify({ table: g.table, score: g.score })].slice(-HISTORY_MAX)
  const done = won(table)
  return {
    ...g,
    table,
    score: Math.max(0, g.score + points),
    moves: g.moves + 1,
    history,
    hint: undefined,
    ...(done ? { status: "won" as const, endedAt: now, waiting: undefined } : {}),
  }
}

export const KLONDIKE_DRAW = kit.defineAction({
  id: "klondike-draw",
  title: "draw from the stock",
  aiDescription:
    "Turn the next cards of the stock onto the waste (1 or 3, as the game's draw), as the user does. When the stock is empty, it turns the waste back over into the stock (it takes points).",
  target: KLONDIKE_GAME.id,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "playing") return NOT_PLAYING
    const r = drawStock(now.table, now.draw)
    if (typeof r === "string") return { declined: r }
    return { next: afterPlay(now, r.table, r.points, ctx.now), result: {} }
  },
})

export const KLONDIKE_MOVE = kit.defineAction({
  id: "klondike-move",
  title: "move cards",
  aiDescription:
    "Move cards in a klondike game, as the user does: from (waste, f0-f3 or t0-t6), to (f0-f3 or t0-t6) and count (how many face-up cards from the top of a column; 1 without it). Returns the status (playing or won). Refused when the cards do not go there, with the reason.",
  target: KLONDIKE_GAME.id,
  args: z.strictObject({ from: PILE_ARG, to: PILE_ARG, count: z.number().int().min(1).max(13).optional() }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "playing") return NOT_PLAYING
    const r = move(now.table, args.from, args.to, args.count ?? 1)
    if (typeof r === "string") return { declined: r }
    const next = afterPlay(now, r.table, r.points, ctx.now)
    return { next, result: { status: next.status } }
  },
})

export const KLONDIKE_UNDO = kit.defineAction({
  id: "klondike-undo",
  title: "undo a move",
  aiDescription: "The user takes back the last move of a klondike game (the user only). It takes points.",
  target: KLONDIKE_GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: now => {
    if (now === "none") return NO_GAME
    if (now.status !== "playing") return NOT_PLAYING
    const prev = now.history[now.history.length - 1]
    if (prev === undefined) return { declined: "There is no move to take back." }
    const { table, score } = JSON.parse(prev) as { table: Table; score: number }
    return {
      next: {
        ...now,
        table,
        score: Math.max(0, Math.min(score, now.score) + POINTS.undo),
        moves: now.moves + 1,
        history: now.history.slice(0, -1),
        hint: undefined,
      },
      result: {},
    }
  },
})

// The letter that asks the AI for a hint (in English; the table text and how to reply). The reply goes to klondike-hint-receive, and if it does not arrive, to klondike-undelivered
function hintLetter(g: KlondikeGame, id: string, workroom: string): Payload {
  const text = [
    `Klondike solitaire: the user asks you for a hint. Cards turn ${g.draw} at a time from the stock.`,
    "Cards are rank and suit: A 2-10 J Q K and S, H, C, D (H and D are red). ## is a face-down card. Foundations f0-f3 build up from A in one suit; columns t0-t6 build down in alternating colors, and an empty column takes only a K.",
    "",
    tableText(g.table),
    "",
    'Choose the best next move and reply with send_message replyTo and args {from, to, count, reason}: from waste, f0-f3 or t0-t6, to f0-f3 or t0-t6, count the face-up cards from the top of a column (1 without it); or {from: "stock", reason} to draw. reason: why, in a sentence or two, in the user\'s language. It is shown to the user, who decides whether to play it. A move that cannot be played is refused; reply again.',
  ].join("\n")
  return letter(g.id, id, workroom, text, { receive: KLONDIKE_HINT_RECEIVE_ID, undelivered: KLONDIKE_UNDELIVERED_ID })
}

export const KLONDIKE_HINT_ASK = kit.defineAction({
  id: "klondike-hint-ask",
  title: "ask for a hint",
  aiDescription:
    "The user asks the AI of a workroom for a hint in a klondike game (the user only): it takes points, and the AI is sent the table and replies with a move and why.",
  target: KLONDIKE_GAME.id,
  userOnly: true,
  args: z.strictObject({ workroom: z.string().min(1) }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "playing") return NOT_PLAYING
    const id = ctx.newId()
    return {
      next: {
        ...now,
        score: Math.max(0, now.score + POINTS.hint),
        ...asking(id, args.workroom),
        hint: undefined,
      },
      result: {},
      payloads: [hintLetter(now, id, args.workroom)],
    }
  },
})

export const KLONDIKE_HINT_RECEIVE = kit.defineAction({
  id: "klondike-hint-receive",
  title: "receive a hint",
  aiDescription:
    'Your hint in a klondike game, as the reply to the letter that asked for it: args {from, to, count, reason}, or {from: "stock", reason} to draw. A move that cannot be played is refused; reply again.',
  target: KLONDIKE_GAME.id,
  receives: "messages",
  args: z.strictObject({ ...MOVE, reason: z.string().max(500) }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    const from = replyFrom(now, ctx.received)
    if ("declined" in from) return from
    const tried =
      args.from === "stock"
        ? drawStock(now.table, now.draw)
        : args.to === undefined
          ? "Name where the cards go with to."
          : move(now.table, args.from, args.to, args.count ?? 1)
    if (typeof tried === "string") return { declined: `${tried} Choose a move that can be played.` }
    const { reason, ...played } = args
    return {
      next: { ...now, waiting: undefined, hint: { ...played, reason, workroom: from.workroom } },
      result: {},
    }
  },
})

export const KLONDIKE_UNDELIVERED = kit.defineAction({
  id: "klondike-undelivered",
  title: "take an undelivered letter",
  aiDescription: "Tells the game that the letter asking for a hint did not arrive.",
  target: KLONDIKE_GAME.id,
  receives: "undelivered",
  args: UNDELIVERED_ARGS,
  run: (now, args) => {
    if (now === "none") return NO_GAME
    return { next: afterUndelivered(now, args), result: {} }
  },
})

export const KLONDIKE_END = kit.defineAction({
  id: "klondike-end",
  title: "end the klondike game",
  aiDescription: "The user puts the klondike game away (the user only).",
  target: KLONDIKE_GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status === "ended") return { next: now, result: {} }
    return { next: { ...now, status: "ended", waiting: undefined, endedAt: now.endedAt ?? ctx.now }, result: {} }
  },
})

// Klondike definitions (the root index.ts joins them with the other games into one plugin)
export const KLONDIKE_PARTS = {
  subjects: [KLONDIKE_GAME],
  actions: [
    KLONDIKE_START,
    KLONDIKE_DRAW,
    KLONDIKE_MOVE,
    KLONDIKE_UNDO,
    KLONDIKE_HINT_ASK,
    KLONDIKE_HINT_RECEIVE,
    KLONDIKE_UNDELIVERED,
    KLONDIKE_END,
  ],
  dialogs: [],
}

declare module "matomezu/catalog" {
  interface SubjectTable {
    "@umaxyon/minigames:klondike-game": typeof KLONDIKE_GAME
  }
  interface ActionTable {
    "@umaxyon/minigames:klondike-start": typeof KLONDIKE_START
    "@umaxyon/minigames:klondike-draw": typeof KLONDIKE_DRAW
    "@umaxyon/minigames:klondike-move": typeof KLONDIKE_MOVE
    "@umaxyon/minigames:klondike-undo": typeof KLONDIKE_UNDO
    "@umaxyon/minigames:klondike-hint-ask": typeof KLONDIKE_HINT_ASK
    "@umaxyon/minigames:klondike-hint-receive": typeof KLONDIKE_HINT_RECEIVE
    "@umaxyon/minigames:klondike-undelivered": typeof KLONDIKE_UNDELIVERED
    "@umaxyon/minigames:klondike-end": typeof KLONDIKE_END
  }
}
