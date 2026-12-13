// Klondike actions: start, flip, move, undo (inside matomezu), and ask for a hint, receive a hint, an old reply, when undelivered (the receiver makes a ctx and calls run directly).
// Also checks that the record shown to the AI has no face-down cards, no contents of the stock, and no seed
import { expect, test } from "bun:test"
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import {
  KLONDIKE_DRAW,
  KLONDIKE_END,
  KLONDIKE_GAME,
  KLONDIKE_HINT_ASK,
  KLONDIKE_HINT_RECEIVE,
  KLONDIKE_MOVE,
  KLONDIKE_START,
  KLONDIKE_UNDELIVERED,
  KLONDIKE_UNDO,
  type KlondikeGame,
} from "../../klondike"
import MINIGAMES from "../../klondike/.."
import { deal, POINTS } from "../../klondike/game/rules"

const make = () =>
  createMatomezu({ plugins: [...BUILTIN, MINIGAMES], controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja" })
const gameOf = (instance: ReturnType<typeof make>, id: string) =>
  instance.state.getState().records["@umaxyon/minigames:klondike-game"]?.[id] as KlondikeGame

let n = 0
const ctxOf = (received?: object) => ({ newId: () => `id${++n}`, now: "2026-12-13T00:00:00.000Z", received }) as never
const fromAI = (workroom: string, inReplyTo: string | undefined) => ({
  envelope: "e",
  from: { kind: "ai", workroom },
  inReplyTo,
  plugin: "@umaxyon/minigames",
})
type Ran = { next?: KlondikeGame; payloads?: { id: string; to: object; text?: string }[]; declined?: string } | null
const run = (def: { run: unknown }, now: KlondikeGame | "none", args: object, ctx = ctxOf()) =>
  (def.run as (n: unknown, a: unknown, c: unknown) => Ran)(now, args, ctx)

const c = (rank: number, suit: number) => suit * 13 + rank - 1
const playing: KlondikeGame = {
  id: "g1",
  draw: 1,
  table: deal(1),
  score: 50,
  moves: 0,
  history: [],
  seed: 1,
  status: "playing",
  startedAt: "2026-12-13T00:00:00.000Z",
}

test("start and flip the stock, and undo returns to the previous table and subtracts points", () => {
  const instance = make()
  const started = instance.actions.perform("@umaxyon/minigames:klondike-start", { draw: 3, seed: 9 })
  expect(started.ok).toBe(true)
  const id = (started as { result: { game: string } }).result.game
  expect(gameOf(instance, id).table).toEqual(deal(9))
  expect(instance.actions.perform("@umaxyon/minigames:klondike-draw", {}, { record: id }).ok).toBe(true)
  expect(gameOf(instance, id).table.waste).toHaveLength(3)
  expect(gameOf(instance, id).moves).toBe(1)
  expect(instance.actions.perform("@umaxyon/minigames:klondike-undo", {}, { record: id }).ok).toBe(true)
  const back = gameOf(instance, id)
  expect(back.table).toEqual(deal(9))
  expect(back.history).toEqual([])
  expect(back.score).toBe(0)
  expect(instance.actions.perform("@umaxyon/minigames:klondike-undo", {}, { record: id }).ok).toBe(false)
})

test("moving adds points, and if the foundations are complete it is a win", () => {
  const table = {
    stock: [],
    waste: [c(13, 3)],
    foundations: [0, 1, 2, 3].map(s => Array.from({ length: s === 3 ? 12 : 13 }, (_, r) => c(r + 1, s))),
    tableau: Array.from({ length: 7 }, () => ({ down: [], up: [] })),
  }
  const r = run(KLONDIKE_MOVE, { ...playing, score: 0, table }, { from: "waste", to: "f3" })
  expect(r?.next?.status).toBe("won")
  expect(r?.next?.score).toBe(POINTS.toFoundation)
  expect(r?.next?.endedAt).toBeDefined()
  expect(run(KLONDIKE_MOVE, playing, { from: "t0", to: "t0" })?.declined).toBeDefined()
})

test("the AI plays flip and move with the same actions as the user, and only the user can start, undo, ask for a hint and quit", () => {
  for (const a of [KLONDIKE_DRAW, KLONDIKE_MOVE]) expect((a as { userOnly?: true }).userOnly).toBeUndefined()
  for (const a of [KLONDIKE_START, KLONDIKE_UNDO, KLONDIKE_HINT_ASK, KLONDIKE_END])
    expect((a as { userOnly?: true }).userOnly).toBe(true)
})

test("the record shown to the AI has no face-down cards, no contents of the stock, no seed, and no previous tables", () => {
  const full = (KLONDIKE_GAME as unknown as { aiFull: (r: KlondikeGame) => Record<string, unknown> }).aiFull(playing)
  expect(full).not.toHaveProperty("seed")
  expect(full).not.toHaveProperty("history")
  const table = full.table as { stock: unknown; tableau: { down: unknown }[] }
  expect(table.stock).toBe(24)
  expect(table.tableau[6]?.down).toBe(6)
})

test("asking for a hint subtracts points and sends 1 letter with the table text, and only a reply with a playable move is accepted (the guard on whether to accept is in the common test)", () => {
  const asked = run(KLONDIKE_HINT_ASK, playing, { workroom: "sub5_work" })
  const waiting = asked?.next?.waiting
  expect(asked?.next?.score).toBe(50 + POINTS.hint)
  expect(asked?.payloads?.[0]?.to).toEqual({ workroom: "sub5_work" })
  expect(asked?.payloads?.[0]?.text).toContain("stock: 24 face-down cards")
  const game = asked?.next as KlondikeGame
  const hint = { from: "stock", reason: "nothing else moves" }
  expect(run(KLONDIKE_HINT_RECEIVE, game, hint, ctxOf(fromAI("sub6_work", waiting)))?.declined).toContain("was asked")
  const bad = run(
    KLONDIKE_HINT_RECEIVE,
    game,
    { from: "waste", to: "f0", reason: "" },
    ctxOf(fromAI("sub5_work", waiting)),
  )
  expect(bad?.declined).toContain("Choose a move")
  const ok = run(KLONDIKE_HINT_RECEIVE, game, hint, ctxOf(fromAI("sub5_work", waiting)))
  expect(ok?.next?.hint).toEqual({ ...hint, workroom: "sub5_work" })
  expect(ok?.next?.waiting).toBeUndefined()
})

test("if undelivered, stop waiting and keep the reason", () => {
  const game = run(KLONDIKE_HINT_ASK, playing, { workroom: "sub5_work" })?.next as KlondikeGame
  const lost = run(KLONDIKE_UNDELIVERED, game, { envelope: game.waiting, reason: "no-ai" })
  expect(lost?.next?.waiting).toBeUndefined()
  expect(lost?.next?.stopped).toBe("no-ai")
})
