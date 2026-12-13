// 対局のアクションとレシーバーのつなぎ方（置く・AI の返事・古い返事・届かなかった時・続ける）を確かめる。
// 始める・置くは matomezu の中で行い（引数の形と利用者だけの印も通る）、レシーバーは届いた 1 通の ctx を作って run を直に呼ぶ（常駐が運ぶ所は matomezu のテスト）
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
// run を直に呼んだ結果（断れば declined、変えれば next と payloads）
type Ran = { next?: Game; payloads?: { id: string; to: object; text?: string }[]; declined?: string } | null
const run = (def: { run: unknown }, now: Game | "none", args: object, ctx = ctxOf()) =>
  (def.run as (n: unknown, a: unknown, c: unknown) => Ran)(now, args, ctx)

test("利用者どうしで始めて置くと、裏返って手番が替わり、何も送らない", () => {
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

test("置けない所と、利用者の番でない時は断る", () => {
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

test("1P が AI なら、始めるとその AI に盤と置ける所の 1 通を送り、その封筒を待つ", () => {
  const r = run(GAME_START, "none", { players: [AI, USER] })
  expect(r?.payloads?.length).toBe(1)
  const letter = r?.payloads?.[0] as { id: string; to: object; text: string }
  expect(letter.to).toEqual({ workroom: "sub5_work" })
  expect(letter.text).toContain("d3 (x=3, y=2)")
  expect(r?.next?.waiting).toBe(letter.id)
})

test("AI の返事で置き、次が利用者なら待たない。古い返事とほかの AI は断る", () => {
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

test("AI どうしなら、返事で置くと相手の AI に次の 1 通を送る（同じ AI どうしなら自分に）", () => {
  const started = run(GAME_START, "none", { players: [AI, AI2] })
  const game = started?.next as Game
  const moved = run(GAME_MOVE_RECEIVE, game, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", game.waiting)))
  expect(moved?.payloads?.[0]?.to).toEqual({ workroom: "sub6_work" })
  const self = run(GAME_START, "none", { players: [AI, AI] })?.next as Game
  const again = run(GAME_MOVE_RECEIVE, self, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", self.waiting)))
  expect(again?.payloads?.[0]?.to).toEqual({ workroom: "sub5_work" })
  expect(moved?.next?.waiting).toBe(moved?.payloads?.[0]?.id)
})

test("待っている 1 通が届かなければ止まり、続けると送り直す。ほかの封筒の結果は受けない", () => {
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

test("やめたあとの返事は断る", () => {
  const started = run(GAME_START, "none", { players: [AI, USER] })
  const game = started?.next as Game
  const ended = run(GAME_END, game, {})?.next as Game
  expect(run(GAME_MOVE_RECEIVE, ended, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", game.waiting)))?.declined).toBeTruthy()
})

// 1P（AI）の番で、手前の 8 行の盤（行ごと 8 文字）から対局を作る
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

test("返事で終局すれば、勝ちを返し、次の 1 通を送らない", () => {
  const moved = run(GAME_MOVE_RECEIVE, at(["122....."], [AI, USER]), { x: 3, y: 0 }, ctxOf(fromAI("sub5_work", "w")))
  expect(moved?.next?.status).toBe("over")
  expect((moved as { result?: { winner?: number } })?.result?.winner).toBe(1)
  expect(moved?.payloads).toEqual([])
})

test("相手がパスなら、同じ AI に次の 1 通を送る", () => {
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

test("打ち直すと、前の 1 通への返事は断る", () => {
  const game = run(GAME_START, "none", { players: [AI, USER] })?.next as Game
  const again = run(GAME_START, game, { players: [AI, USER] })?.next as Game
  expect(again.id).toBe(game.id)
  expect(run(GAME_MOVE_RECEIVE, again, { x: 3, y: 2 }, ctxOf(fromAI("sub5_work", game.waiting)))?.declined).toContain(
    "no longer waiting",
  )
})
