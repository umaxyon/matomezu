// 届いた試験の次の一手: 始められるなら始め、始められない訳が続けば返し、返した物は時間が過ぎたら返し直す
import { expect, test } from "bun:test"
import { NO_EFFORT } from "../../../web/src/plugins/base"
import { type ArrivedSight, arrivedMove } from "../../../web/src/plugins/model-trial/arrived-move"
import type { ArrivedTrial } from "../../../web/src/plugins/model-trial/request"
import type { Candidate } from "../../../web/src/plugins/model-trial/venue"

const START = Date.parse("2026-12-25T00:00:00.000Z")
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString()
const arrived = (state: ArrivedTrial["state"] = { kind: "waiting" }): ArrivedTrial => ({
  id: "a",
  pairedHost: "p",
  hostId: "h",
  request: "r",
  envelope: "e",
  asker: "sub6",
  target: "codex",
  arrivedAt: at(0),
  state,
})
const ai = (room: object = {}) =>
  ({ participant: "x", program: "Codex", model: "gpt", effort: NO_EFFORT, room: { id: "w", ...room } }) as Candidate
const sight = (seconds: number, more: Partial<ArrivedSight> = {}): ArrivedSight => ({
  now: START + seconds * 1000,
  since: START,
  allowed: true,
  chosen: ai(),
  onTrial: false,
  starts: 0,
  ...more,
})
const why = (seconds: number, more: Partial<ArrivedSight>) => {
  const move = arrivedMove(arrived(), sight(seconds, more))
  return move.kind === "return" ? move.why : move.kind
}

test("試せる AI が居れば始め、3 回始めても残っていれば、用意が断られたと返す", () => {
  expect(why(1, {})).toBe("start")
  expect(why(30, { starts: 2 })).toBe("start")
  expect(why(40, { starts: 3 })).toBe("not-prepared")
})

test("始められない訳は、少し待っても続いていれば返す", () => {
  const work = { subject: "t", id: "1" }
  for (const [more, expected] of [
    [{ chosen: undefined }, "no-ai"],
    [{ onTrial: true }, "on-trial"],
    [{ chosen: ai({ work }) }, "working"],
    [{ chosen: ai({ handoffTarget: work }) }, "handing-over"],
  ] as const) {
    expect(why(7, more)).toBe("wait")
    expect(why(8, more)).toBe(expected)
  }
})

test("許しが外れていればすぐに、5 分を過ぎていれば試せる AI が居ても、始めずに返す", () => {
  expect(why(1, { allowed: false })).toBe("not-allowed")
  expect(why(300, {})).toBe("start")
  expect(why(301, {})).toBe("expired")
})

test("試験の間は何もせず、返した物は、時間が過ぎたらもう一度返す", () => {
  expect(arrivedMove(arrived({ kind: "on-trial", trial: "t" }), sight(900))).toEqual({ kind: "wait" })
  const state = {
    kind: "returning",
    returned: { kind: "not-started", why: "no-ai" },
    since: at(0),
    sentAt: at(0),
  } as const
  const move = (seconds: number, failed: boolean) => arrivedMove(arrived({ ...state, failed }), sight(seconds))
  expect(move(599, false)).toEqual({ kind: "wait" })
  expect(move(600, false)).toEqual({ kind: "return" })
  expect(move(59, true)).toEqual({ kind: "wait" })
  expect(move(60, true)).toEqual({ kind: "return" })
})
