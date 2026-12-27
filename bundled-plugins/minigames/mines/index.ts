// Mines definitions: the board (record kind mines-game) and the actions start, open, flag, ask for a hint, receive a hint, take an undelivered letter, and quit.
// Open and flag are played with the same actions by the user and the AI. A hint only returns a move; the user decides whether to play it
import { type Payload, UNDELIVERED_ARGS, z } from "matomezu"
import { afterUndelivered, asking, HINT_STATE, hintLetter as letter, replyFrom } from "../common/hint"
import { kit } from "../kit"
import { type Board, boardText, FLAG, flag, HIDDEN, minesLeft, open } from "./game/rules"

const PLACE = z.enum(["card", "lane", "area"]) // beginner is a card in a lane, intermediate is a frame the size of one lane, expert is the content area
const LEVEL = z.enum(["beginner", "intermediate", "expert"]) // difficulty (the ratio of mines; DENSITY in game/rules.ts)
const STATUS = z.enum(["playing", "won", "lost", "ended"])
const CELL = { x: z.number().int().min(0), y: z.number().int().min(0) }
const HINT = z.strictObject({
  ...CELL,
  action: z.enum(["open", "flag"]),
  reason: z.string().max(500),
  workroom: z.string().min(1),
})

const RECORD = z.strictObject({
  id: z.string().min(1),
  place: PLACE,
  level: LEVEL,
  helper: z.string().min(1).optional(), // the workroom to ask for hints (the user chooses it at start; if none, no hints are asked)
  w: z.number().int().min(5).max(60),
  h: z.number().int().min(5).max(40),
  count: z.number().int().min(1),
  cells: z.string(),
  mines: z.array(z.number().int().min(0)).optional(), // the cells with mines (not shown to the AI; none until the first open)
  seed: z.number().int(),
  status: STATUS,
  startedAt: z.string(),
  endedAt: z.string().optional(),
  hint: HINT.optional(),
  ...HINT_STATE,
})
export type MinesGame = z.infer<typeof RECORD>

const boardOf = (g: MinesGame): Board => ({ w: g.w, h: g.h, count: g.count, cells: g.cells, mines: g.mines })

export const MINES_GAME = kit.defineSubject({
  id: "mines-game",
  title: "mines game",
  aiDescription:
    "A minesweeper game: place (card: in the working lane of the top task board, lane: beside its lanes, area: the content area), level (beginner, intermediate or expert), helper (the workroom the user asks for hints), w and h (columns and rows), count (mines), cells (w×h characters, row by row from the top left: . closed, F flag, 0-8 open with the number of mines around it, * the mine that was opened), status (playing, won, lost, ended), hint (the last hint of an AI: the square, open or flag, and why) and waiting (the id of the letter asking an AI for a hint). Open and flag squares with mines-open and mines-flag, as the user does.",
  record: RECORD,
  keys: {
    startedAt: { type: "text", of: g => g.startedAt },
    status: { type: "text", of: g => g.status },
    place: { type: "text", of: g => g.place },
  },
  aiBrief: g =>
    `${g.w}×${g.h}, ${g.count} mines, ${g.status}${g.status === "playing" ? `, ${minesLeft(boardOf(g))} left` : ""}`,
  aiFull: ({ mines: _mines, seed: _seed, ...rest }) => rest, // the mines can also be found from the seed and the first cell
  aiList: { order: { key: "startedAt", dir: "desc" }, limit: 20 },
})

const NO_GAME = { declined: "Name the game with on.record." }
const NOT_PLAYING = { declined: "The game is not being played." }

const MINES_HINT_RECEIVE_ID = kit.name("mines-hint-receive")
const MINES_UNDELIVERED_ID = kit.name("mines-undelivered")

// Start (without on, make a board; with the board on, restart that board from the beginning). The mines are decided from the seed at the first open (none at the first cell or around it)
export const MINES_START = kit.defineAction({
  id: "mines-start",
  title: "start a mines game",
  aiDescription:
    "The user starts a minesweeper game (the user only): place, level (beginner, intermediate or expert), helper (the workroom asked for hints), w, h, count and seed (the mines are laid from it at the first square opened, never on it or around it). On a game, start it again. Returns the game's id.",
  target: MINES_GAME.id,
  userOnly: true,
  args: z.strictObject({
    place: PLACE,
    level: LEVEL,
    helper: z.string().min(1).optional(),
    w: z.number().int().min(5).max(60),
    h: z.number().int().min(5).max(40),
    count: z.number().int().min(1),
    seed: z.number().int(),
  }),
  run: (now, args, ctx) => {
    if (args.count > args.w * args.h - 9) return { declined: "Too many mines for the board." }
    const game: MinesGame = {
      id: now === "none" ? ctx.newId() : now.id,
      place: args.place,
      level: args.level,
      ...(args.helper !== undefined ? { helper: args.helper } : {}),
      w: args.w,
      h: args.h,
      count: args.count,
      cells: HIDDEN.repeat(args.w * args.h),
      seed: args.seed,
      status: "playing",
      startedAt: ctx.now,
    }
    return { next: game, result: { game: game.id } }
  },
})

// The board after opening (with the end time if the win or loss is decided). A hint is cleared once a move is played
function afterMove(g: MinesGame, board: Board, outcome: "playing" | "won" | "lost", now: string): MinesGame {
  return {
    ...g,
    cells: board.cells,
    ...(board.mines ? { mines: [...board.mines] } : {}),
    status: outcome,
    hint: undefined,
    ...(outcome === "playing" ? {} : { endedAt: now, waiting: undefined }),
  }
}

export const MINES_OPEN = kit.defineAction({
  id: "mines-open",
  title: "open a square",
  aiDescription:
    "Open the square {x, y} of a minesweeper game (x the column and y the row, from 0 at the top left), as the user does. On an open number whose flags around it are as many as the number, it opens the closed squares around it. Returns the status (playing, won or lost). Refused on a flag or on a square that cannot be opened, with the reason.",
  target: MINES_GAME.id,
  args: z.strictObject(CELL),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "playing") return NOT_PLAYING
    const r = open(boardOf(now), args.x, args.y, now.seed)
    if (typeof r === "string") return { declined: r }
    const next = afterMove(now, r.board, r.outcome, ctx.now)
    return { next, result: { status: next.status } }
  },
})

export const MINES_FLAG = kit.defineAction({
  id: "mines-flag",
  title: "flag a square",
  aiDescription: "Put a flag on the closed square {x, y} of a minesweeper game, or take it away, as the user does.",
  target: MINES_GAME.id,
  args: z.strictObject(CELL),
  run: (now, args) => {
    if (now === "none") return NO_GAME
    if (now.status !== "playing") return NOT_PLAYING
    const b = flag(boardOf(now), args.x, args.y)
    if (typeof b === "string") return { declined: b }
    return { next: { ...now, cells: b.cells, hint: undefined }, result: {} }
  },
})

// The letter that asks the AI for a hint (in English; the board picture and how to reply). The reply goes to mines-hint-receive, and if it does not arrive, to mines-undelivered
function hintLetter(g: MinesGame, id: string, workroom: string): Payload {
  const text = [
    `Minesweeper: the user asks you for a hint. The board is ${g.w} columns × ${g.h} rows with ${g.count} mines (${minesLeft(boardOf(g))} not flagged).`,
    ". is closed, F a flag, 0-8 an open square with the number of mines around it. Columns are numbered from 0 on the top (shown by their last digit), rows from 0 on the left.",
    "",
    boardText(boardOf(g)),
    "",
    'Choose one closed square that is safe to open, or one that surely has a mine, and reply with send_message replyTo and args {x, y, action: "open" or "flag", reason} (reason: why, in a sentence or two, in the user\'s language). It is shown to the user, who decides whether to play it. A square that is not closed is refused; reply again.',
  ].join("\n")
  return letter(g.id, id, workroom, text, { receive: MINES_HINT_RECEIVE_ID, undelivered: MINES_UNDELIVERED_ID })
}

export const MINES_HINT_ASK = kit.defineAction({
  id: "mines-hint-ask",
  title: "ask for a hint",
  aiDescription:
    "The user asks the AI of a workroom for a hint in a minesweeper game (the user only): it is sent the board, and replies with a square and why.",
  target: MINES_GAME.id,
  userOnly: true,
  args: z.strictObject({ workroom: z.string().min(1) }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "playing") return NOT_PLAYING
    const id = ctx.newId()
    return {
      next: { ...now, ...asking(id, args.workroom), hint: undefined },
      result: {},
      payloads: [hintLetter(now, id, args.workroom)],
    }
  },
})

export const MINES_HINT_RECEIVE = kit.defineAction({
  id: "mines-hint-receive",
  title: "receive a hint",
  aiDescription:
    'Your hint in a minesweeper game, as the reply to the letter that asked for it: args {x, y, action: "open" or "flag", reason}. A square that is not closed is refused; reply again.',
  target: MINES_GAME.id,
  receives: "messages",
  args: z.strictObject({ ...CELL, action: z.enum(["open", "flag"]), reason: z.string().max(500) }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    const from = replyFrom(now, ctx.received)
    if ("declined" in from) return from
    if (args.x >= now.w || args.y >= now.h) return { declined: "That square is outside the board." }
    const c = now.cells[args.y * now.w + args.x]
    if (c !== HIDDEN && c !== FLAG) return { declined: "That square is open already. Choose a closed square." }
    return {
      next: {
        ...now,
        waiting: undefined,
        hint: { x: args.x, y: args.y, action: args.action, reason: args.reason, workroom: from.workroom },
      },
      result: {},
    }
  },
})

export const MINES_UNDELIVERED = kit.defineAction({
  id: "mines-undelivered",
  title: "take an undelivered letter",
  aiDescription: "Tells the game that the letter asking for a hint did not arrive.",
  target: MINES_GAME.id,
  receives: "undelivered",
  args: UNDELIVERED_ARGS,
  run: (now, args) => {
    if (now === "none") return NO_GAME
    return { next: afterUndelivered(now, args), result: {} }
  },
})

export const MINES_END = kit.defineAction({
  id: "mines-end",
  title: "end the mines game",
  aiDescription: "The user puts the minesweeper game away (the user only).",
  target: MINES_GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status === "ended") return { next: now, result: {} }
    return { next: { ...now, status: "ended", waiting: undefined, endedAt: now.endedAt ?? ctx.now }, result: {} }
  },
})

// Mines definitions (the root index.ts joins them with the other games into one plugin)
export const MINES_PARTS = {
  subjects: [MINES_GAME],
  actions: [MINES_START, MINES_OPEN, MINES_FLAG, MINES_HINT_ASK, MINES_HINT_RECEIVE, MINES_UNDELIVERED, MINES_END],
  dialogs: [],
}

declare module "matomezu/catalog" {
  interface SubjectTable {
    "@umaxyon/minigames:mines-game": typeof MINES_GAME
  }
  interface ActionTable {
    "@umaxyon/minigames:mines-start": typeof MINES_START
    "@umaxyon/minigames:mines-open": typeof MINES_OPEN
    "@umaxyon/minigames:mines-flag": typeof MINES_FLAG
    "@umaxyon/minigames:mines-hint-ask": typeof MINES_HINT_ASK
    "@umaxyon/minigames:mines-hint-receive": typeof MINES_HINT_RECEIVE
    "@umaxyon/minigames:mines-undelivered": typeof MINES_UNDELIVERED
    "@umaxyon/minigames:mines-end": typeof MINES_END
  }
}
