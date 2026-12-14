// Tests how the game actions and the receiver connect (put, the AI's reply, an old reply, when undelivered, continue).
// Start and put run inside matomezu (the argument shape and the user-only mark also pass); the receiver makes the ctx of an arrived letter and calls run directly (carrying by the resident is tested in matomezu)
import { expect, test } from "bun:test"
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import {
  GAME_END,
  GAME_MOVE_RECEIVE,
  GAME_RESUME,
  GAME_START,
  GAME_UNDELIVERED,
  type Game,
  type Player,
} from "../../reversi"
import MINIGAMES from "../../reversi/.."

const make = () =>
  createMatomezu({ plugins: [...BUILTIN, MINIGAMES], controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja" })
const USER: Player = { kind: "user" }
const AI: Player = { kind: "ai", workroom: "sub5_work" }
const AI2: Player = { kind: "ai", workroom: "sub6_work" }

const gameOf = (instance: ReturnType<typeof make>, id: string) =>
  instance.state.getState().records["@umaxyon/minigames:reversi-game"]?.[id] as Game

let n = 0
const ctxOf = (received?: object) => ({ newId: () => `id${++n}`, now: "2026-11-29T00:00:00.000Z", received }) as never
const fromAI = (workroom: string, inReplyTo: string | undefined) => ({
  envelope: "e",
  from: { kind: "ai", workroom },
  inReplyTo,
  plugin: "@umaxyon/minigames",
})
// The result of calling run directly (declined if refused; next and payloads if it changes)
type Ran = { next?: Game; payloads?: { id: string; to: object; text?: string }[]; declined?: string } | null
const run = (def: { run: unknown }, now: Game | "none", args: object, ctx = ctxOf()) =>
  (def.run as (n: unknown, a: unknown, c: unknown) => Ran)(now, args, ctx)

test("start between users and put: it flips, the turn changes, and nothing is sent", () => {
  const instance = make()
  const started = instance.actions.perform("@umaxyon/minigames:reversi-start", { players: [USER, USER] })
  expect(started.ok).toBe(true)
  const id = (started as { result: { game: string } }).result.game
  const placed = instance.actions.perform("@umaxyon/minigames:reversi-place", { x: 3, y: 2 }, { record: id })
  expect(placed.ok).toBe(true)
  const g = gameOf(instance, id)
  expect(g.turn).toBe(2)
  expect(g.board.split("").filter(c => c === "1").length).toBe(4)
  expect(g.waiting).toBeUndefined()
})

test("refuse a place that cannot be put, and when it is not the user's turn", () => {
  const instance = make()
  const started = instance.actions.perform("@umaxyon/minigames:reversi-start", { players: [AI, USER] })
  const id = (started as { result: { game: string } }).result.game
  expect(instance.actions.perform("@umaxyon/minigames:reversi-place", { x: 3, y: 2 }, { record: id })).toMatchObject({
    ok: false,
    reason: "refused",
  })
  const mine = instance.actions.perform("@umaxyon/minigames:reversi-start", { players: [USER, AI] })
  const id2 = (mine as { result: { game: string } }).result.game
  expect(instance.actions.perform("@umaxyon/minigames:reversi-place", { x: 0, y: 0 }, { record: id2 })).toMatchObject({
    ok: false,
    reason: "refused",
  })
})

test("if 1P is an AI, starting sends that AI a letter with the board and the places to put, and waits for its envelope", () => {
  const r = run(GAME_START, "none", { players: [AI, USER] })
  expect(r?.payloads?.length).toBe(1)
  const letter = r?.payloads?.[0] as { id: string; to: object; text: string }
  expect(letter.to).toEqual({ workroom: "sub5_work" })
  expect(letter.text).toContain("d3 (x=3, y=2)")
  expect(r?.next?.waiting).toBe(letter.id)
})

test("put by the AI's reply, and do not wait if the next is a user. Refuse an old reply and other AIs", () => {
  const started = run(GAME_START, "none", { players: [AI, USER] })
  const game = started?.next as Game
  const waiting = game.waiting as string
  expect(run(GAME_MOVE_RECEIVE, game, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", "old")))?.declined).toContain(
    "no longer waiting",
  )
  expect(run(GAME_MOVE_RECEIVE, game, { x: 3, y: 2 }, ctxOf(fromAI("sub6_work", waiting)))?.declined).toContain(
    "not your turn",
  )
  expect(run(GAME_MOVE_RECEIVE, game, { x: 0, y: 0 }, ctxOf(fromAI("sub5_work", waiting)))?.declined).toContain(
    "Legal moves",
  )
  const moved = run(GAME_MOVE_RECEIVE, game, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", waiting)))
  expect(moved?.next?.turn).toBe(2)
  expect(moved?.next?.waiting).toBeUndefined()
  expect(moved?.payloads).toEqual([])
})

test("between AIs, putting by a reply sends the next letter to the other AI (to itself if the same AI)", () => {
  const started = run(GAME_START, "none", { players: [AI, AI2] })
  const game = started?.next as Game
  const moved = run(GAME_MOVE_RECEIVE, game, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", game.waiting)))
  expect(moved?.payloads?.[0]?.to).toEqual({ workroom: "sub6_work" })
  const self = run(GAME_START, "none", { players: [AI, AI] })?.next as Game
  const again = run(GAME_MOVE_RECEIVE, self, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", self.waiting)))
  expect(again?.payloads?.[0]?.to).toEqual({ workroom: "sub5_work" })
  expect(moved?.next?.waiting).toBe(moved?.payloads?.[0]?.id)
})

test("if the waiting letter is undelivered, it stops, and continuing sends it again. The result of another envelope is not accepted", () => {
  const started = run(GAME_START, "none", { players: [AI, USER] })
  const game = started?.next as Game
  expect(run(GAME_UNDELIVERED, game, { envelope: "other", reason: "rally-limit" })).toEqual({
    declined: "The letter is not one the game waits for.",
  })
  const stopped = run(GAME_UNDELIVERED, game, { envelope: game.waiting as string, reason: "rally-limit" })
  expect(stopped?.next).toMatchObject({ status: "stopped", stopped: "rally-limit", waiting: undefined })
  const resumed = run(GAME_RESUME, stopped?.next as Game, {})
  expect(resumed?.next?.status).toBe("playing")
  expect(resumed?.payloads?.length).toBe(1)
  expect(resumed?.next?.waiting).toBe(resumed?.payloads?.[0]?.id)
})

test("refuse a reply after quitting", () => {
  const started = run(GAME_START, "none", { players: [AI, USER] })
  const game = started?.next as Game
  const ended = run(GAME_END, game, {})?.next as Game
  expect(run(GAME_MOVE_RECEIVE, ended, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", game.waiting)))?.declined).toBeTruthy()
})

// On the turn of 1P (AI), make a game from the board of 8 rows in front (8 characters per row)
const at = (rows: string[], players: [Player, Player]): Game => ({
  id: "g",
  players,
  board: [...rows, ...Array(8 - rows.length).fill("........")].join(""),
  turn: 1,
  status: "playing",
  waiting: "w",
  moves: [],
  startedAt: "2026-11-29T00:00:00.000Z",
})

test("if a reply ends the game, return the win and do not send the next letter", () => {
  const moved = run(GAME_MOVE_RECEIVE, at(["122....."], [AI, USER]), { x: 3, y: 0 }, ctxOf(fromAI("sub5_work", "w")))
  expect(moved?.next?.status).toBe("over")
  expect((moved as { result?: { winner?: number } })?.result?.winner).toBe(1)
  expect(moved?.payloads).toEqual([])
})

test("if the opponent passes, send the next letter to the same AI", () => {
  const moved = run(
    GAME_MOVE_RECEIVE,
    at(["122.....", "2......."], [AI, USER]),
    { x: 3, y: 0 },
    ctxOf(fromAI("sub5_work", "w")),
  )
  expect(moved?.next?.turn).toBe(1)
  expect(moved?.payloads?.[0]?.to).toEqual({ workroom: "sub5_work" })
  expect(moved?.next?.waiting).toBe(moved?.payloads?.[0]?.id)
})

test("after playing again, refuse the reply to the previous letter", () => {
  const game = run(GAME_START, "none", { players: [AI, USER] })?.next as Game
  const again = run(GAME_START, game, { players: [AI, USER] })?.next as Game
  expect(again.id).toBe(game.id)
  expect(run(GAME_MOVE_RECEIVE, again, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", game.waiting)))?.declined).toContain(
    "no longer waiting",
  )
})
