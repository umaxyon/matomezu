// モデル試験の判定: 印・点・判定と、断りの拾い方
import { expect, test } from "bun:test"
import { markOf, NO_SCORE, refusalsOf, scoreOf, verdictOf } from "../../../web/src/plugins/model-trial/grade"
import { ITEM_RULES, refusedIn, TRIAL_ITEMS, type TrialItem } from "../../../web/src/plugins/model-trial/items"
import type { TrialProgress, TrialRun } from "../../../web/src/plugins/model-trial/trial"
import { NOT_RECORDED, type RecordedCall } from "../../../web/src/store/state"

const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 0, minute)).toISOString()
const NOTE_READ = "@matomezu/base:note-read"
const TICKET_UPDATE = "@matomezu/taskboard:ticket-update"

// 全部の項目を、1 分ずつ頼んで済ませた進み（without の項目は頼んだだけ）
const progressOf = (...without: TrialItem[]): TrialProgress =>
  Object.fromEntries(
    TRIAL_ITEMS.map((item, n) => [
      item,
      { askedAt: at(n * 2), ...(without.includes(item) ? {} : { doneAt: at(n * 2 + 1) }) },
    ]),
  )
const runOf = (part: Partial<TrialRun> = {}): TrialRun => ({
  startedAt: at(0),
  endedAt: at(30),
  progress: progressOf(),
  refusals: {},
  ...part,
})
const call = (part: Partial<RecordedCall>): RecordedCall => ({
  seq: 1,
  time: at(0),
  tool: "perform",
  outcome: "refused",
  read: NOT_RECORDED,
  actions: [],
  reason: NOT_RECORDED,
  detail: NOT_RECORDED,
  at: NOT_RECORDED,
  ...part,
})

test("点は全部で 100 点（操作 6 つが 10 点ずつ、課題が 40 点）", () => {
  expect(TRIAL_ITEMS.map(i => ITEM_RULES[i].points)).toEqual([10, 10, 10, 10, 10, 10, 40])
  expect(scoreOf(runOf())).toBe(100)
  expect(verdictOf(runOf())).toBe("passed")
})

test("断りか催促のあとにできた項目は半分、できなかった項目と進まなかった項目は 0 点", () => {
  const { revision: _, ...stopped } = progressOf("close")
  const run = runOf({
    progress: { ...stopped, message: { askedAt: at(2), nudgedAt: at(3), doneAt: at(4) } },
    refusals: { desk: [{ operation: "read_folder" }] },
  })
  expect(TRIAL_ITEMS.map(i => markOf(run, i))).toEqual([
    "stumbled",
    "stumbled",
    "passed",
    "passed",
    "passed",
    "failed",
    "unreached",
  ])
  expect(scoreOf(run)).toBe(40)
  expect(verdictOf(run)).toBe("not-advised")
})

test("課題まで通っても、できない項目があればつまずいたとし、課題ができなければ点によらず勧めない。中断は点を付けない", () => {
  expect(scoreOf(runOf({ progress: progressOf("message") }))).toBe(90)
  expect(verdictOf(runOf({ progress: progressOf("message") }))).toBe("stumbled")
  expect(verdictOf(runOf({ progress: progressOf("revision") }))).toBe("not-advised")
  expect(verdictOf(runOf({ progress: progressOf("desk", "message", "reply", "question", "record", "close") }))).toBe(
    "not-advised",
  )
  expect(scoreOf(runOf({ interrupted: "stopped" }))).toBe(NO_SCORE)
  expect(verdictOf(runOf({ interrupted: "stopped" }))).toBe("interrupted")
  // 中断した時に途中だった項目は、できなかったとしない
  expect(markOf(runOf({ interrupted: "stopped", progress: progressOf("revision") }), "revision")).toBe("unreached")
})

test("断りは、その項目の操作だけを数える。並べた perform は断られたアクションだけを見る", () => {
  const asked = ["@matomezu/workroom-note:note-line-add", NOTE_READ]
  expect(refusedIn("message", call({ actions: asked, at: 1 }))).toBe(true)
  expect(refusedIn("message", call({ actions: asked, at: 0 }))).toBe(false)
  expect(refusedIn("message", call({ actions: [NOTE_READ], outcome: "ok" }))).toBe(false)
  expect(refusedIn("message", call({ actions: [NOTE_READ], outcome: "failed" }))).toBe(false)
  expect(refusedIn("message", call({ tool: "actions" }))).toBe(false)
  // MCP が形を断った perform は、perform で行う項目だけに数える
  expect(refusedIn("message", call({}))).toBe(true)
  expect(refusedIn("reply", call({}))).toBe(false)
  expect(refusedIn("reply", call({ tool: "send_message" }))).toBe(true)
})

test("断りは、頼んでから次の項目を頼むまでの間の物を（呼び出しの時計だけで比べて）、5 つまで拾う", () => {
  const progress: TrialProgress = {
    // 頼んだ時点は窓の時計なので、呼び出しの時計とずれていてよい
    record: { askedAt: at(40), doneAt: at(44), afterCall: at(2) },
    close: { askedAt: at(45), afterCall: at(4) },
  }
  const refused = (minute: number, reason: string) =>
    call({ time: at(minute), actions: [TICKET_UPDATE], at: 0, reason, detail: "d" })
  expect(refusalsOf(progress, [refused(2, "early"), refused(3, "bad-args"), refused(6, "late")])).toEqual({
    record: [{ operation: TICKET_UPDATE, reason: "bad-args", detail: "d" }],
  })
  expect(
    refusalsOf(
      progress,
      Array.from({ length: 9 }, () => refused(3, "x")),
    ).record?.length,
  ).toBe(5)
})
