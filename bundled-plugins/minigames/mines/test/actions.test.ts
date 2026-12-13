// 地雷さがしのアクション: 始めて開ける・旗（matomezu の中で）と、ヒントを頼む・受ける・古い返事・届かなかった時（レシーバーは ctx を作って run を直に）。
// AI に見せるレコードに地雷のマスが無い事も確かめる
import { expect, test } from "bun:test"
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import MINIGAMES from "../.."
import {
  MINES_END,
  MINES_FLAG,
  MINES_GAME,
  MINES_HINT_ASK,
  MINES_HINT_RECEIVE,
  MINES_OPEN,
  MINES_START,
  MINES_UNDELIVERED,
  type MinesGame,
} from ".."

const make = () =>
  createMatomezu({ plugins: [...BUILTIN, MINIGAMES], controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja" })
const gameOf = (instance: ReturnType<typeof make>, id: string) =>
  instance.state.getState().records["@umaxyon/minigames:mines-game"]?.[id] as MinesGame
const START = { place: "area", w: 9, h: 9, count: 10, seed: 5 } as const

let n = 0
const ctxOf = (received?: object) => ({ newId: () => `id${++n}`, now: "2026-12-13T00:00:00.000Z", received }) as never
const fromAI = (workroom: string, inReplyTo: string | undefined) => ({
  envelope: "e",
  from: { kind: "ai", workroom },
  inReplyTo,
  plugin: "@umaxyon/minigames",
})
type Ran = { next?: MinesGame; payloads?: { id: string; to: object; text?: string }[]; declined?: string } | null
const run = (def: { run: unknown }, now: MinesGame | "none", args: object, ctx = ctxOf()) =>
  (def.run as (n: unknown, a: unknown, c: unknown) => Ran)(now, args, ctx)

const playing: MinesGame = {
  id: "g1",
  place: "area",
  w: 5,
  h: 5,
  count: 1,
  cells: ".".repeat(25),
  mines: [0],
  seed: 1,
  status: "playing",
  startedAt: "2026-12-13T00:00:00.000Z",
}

test("始めて開けると地雷が決まって広がり、旗を立てられる", () => {
  const instance = make()
  const started = instance.actions.perform("@umaxyon/minigames:mines-start", START)
  expect(started.ok).toBe(true)
  const id = (started as { result: { game: string } }).result.game
  expect(instance.actions.perform("@umaxyon/minigames:mines-open", { x: 4, y: 4 }, { record: id }).ok).toBe(true)
  const g = gameOf(instance, id)
  expect(g.mines).toHaveLength(10)
  expect(g.cells[4 * 9 + 4]).toBe("0")
  const closed = g.cells.indexOf(".")
  const flagged = instance.actions.perform(
    "@umaxyon/minigames:mines-flag",
    { x: closed % 9, y: Math.floor(closed / 9) },
    { record: id },
  )
  expect(flagged.ok).toBe(true)
  expect(gameOf(instance, id).cells[closed]).toBe("F")
})

test("レーンとカードに出す盤はプロジェクトを要り、地雷が多すぎれば断る", () => {
  const instance = make()
  expect(instance.actions.perform("@umaxyon/minigames:mines-start", { ...START, place: "card" }).ok).toBe(false)
  expect(instance.actions.perform("@umaxyon/minigames:mines-start", { ...START, count: 80 }).ok).toBe(false)
})

test("開ける・旗は AI も利用者と同じアクションで打て、始める・ヒントを頼む・やめるは利用者だけ", () => {
  for (const a of [MINES_OPEN, MINES_FLAG]) expect((a as { userOnly?: true }).userOnly).toBeUndefined()
  for (const a of [MINES_START, MINES_HINT_ASK, MINES_END]) expect((a as { userOnly?: true }).userOnly).toBe(true)
})

test("AI に見せるレコードには地雷のマスも種も無い", () => {
  const full = (MINES_GAME as unknown as { aiFull: (r: MinesGame) => object }).aiFull(playing)
  expect(full).not.toHaveProperty("mines")
  expect(full).not.toHaveProperty("seed")
  expect(full).toHaveProperty("cells")
})

test("ヒントを頼むと盤の絵を 1 通送り、待っている 1 通への返事だけを受ける", () => {
  const asked = run(MINES_HINT_ASK, playing, { workroom: "sub5_work" })
  const waiting = asked?.next?.waiting
  expect(waiting).toBeDefined()
  expect(asked?.payloads?.[0]?.to).toEqual({ workroom: "sub5_work" })
  expect(asked?.payloads?.[0]?.text).toContain(" 0 .....")
  const game = asked?.next as MinesGame
  const hint = { x: 4, y: 4, action: "open", reason: "far from the mine" } as const
  expect(run(MINES_HINT_RECEIVE, game, hint, ctxOf(fromAI("sub5_work", "old")))?.declined).toContain("no longer")
  expect(run(MINES_HINT_RECEIVE, game, hint, ctxOf(fromAI("sub6_work", waiting)))?.declined).toContain("was asked")
  const ok = run(MINES_HINT_RECEIVE, game, hint, ctxOf(fromAI("sub5_work", waiting)))
  expect(ok?.next?.hint).toEqual({ ...hint, workroom: "sub5_work" })
  expect(ok?.next?.waiting).toBeUndefined()
})

test("開いているマスのヒントは断り、届かなければ待つのをやめて理由を残す", () => {
  const asked = run(MINES_HINT_ASK, { ...playing, cells: `....1${".".repeat(20)}` }, { workroom: "sub5_work" })
  const game = asked?.next as MinesGame
  const r = run(
    MINES_HINT_RECEIVE,
    game,
    { x: 4, y: 0, action: "open", reason: "" },
    ctxOf(fromAI("sub5_work", game.waiting)),
  )
  expect(r?.declined).toContain("open already")
  const lost = run(MINES_UNDELIVERED, game, { envelope: game.waiting, reason: "no-ai" })
  expect(lost?.next?.waiting).toBeUndefined()
  expect(lost?.next?.stopped).toBe("no-ai")
})
