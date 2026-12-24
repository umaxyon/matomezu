// 試験の次の一手: 項目を順に頼み、できたかを AI が作った物と記録から見て、止まったら催促し、時間が過ぎたら先へ進むか終える
import { expect, test } from "bun:test"
import { NOT_RECORDED, type RecordedCall } from "../../../web/src/plugin-api"
import { TRIAL_ITEMS, type TrialItem } from "../../../web/src/plugins/model-trial/items"
import { nextMove, type TrialSight } from "../../../web/src/plugins/model-trial/next-move"
import { isRevised, logMarkOf, TICKET_BODY } from "../../../web/src/plugins/model-trial/tasks"
import { runningOf, type Trial, type TrialProgress } from "../../../web/src/plugins/model-trial/trial"

const START = Date.parse("2026-12-23T00:00:00.000Z")
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString()
const call = (tool: string, more: Partial<RecordedCall> = {}): RecordedCall => ({
  seq: 1,
  time: at(5),
  tool,
  outcome: "ok",
  read: NOT_RECORDED,
  actions: [],
  reason: NOT_RECORDED,
  detail: NOT_RECORDED,
  at: NOT_RECORDED,
  ...more,
})

const trialAt = (progress: TrialProgress): Trial => ({
  id: "abcdef12-0000",
  participant: "p",
  workroom: "w",
  project: "pr",
  ticket: "t",
  program: "Claude",
  model: "haiku",
  startedAt: at(0),
  earlierSheets: ["before"],
  progress,
})
// item より前の項目を済ませ、item を頼んだところの試験
const asked = (item: TrialItem, step: { nudgedAt?: string } = {}, before: Partial<TrialProgress> = {}) => {
  const done = TRIAL_ITEMS.slice(0, TRIAL_ITEMS.indexOf(item)).map(i => [i, { askedAt: at(0), doneAt: at(1) }])
  return trialAt({ ...Object.fromEntries(done), ...before, [item]: { askedAt: at(10), ...step } })
}
const sight = (more: Partial<TrialSight> = {}, seconds = 11): TrialSight => ({
  now: START + seconds * 1000,
  here: true,
  blocked: false,
  replied: false,
  running: { model: "haiku" },
  quietSince: START,
  completed: false,
  work: "trial",
  body: TICKET_BODY,
  notes: [],
  calls: [call("view")],
  sheets: [],
  receipts: [],
  requests: [],
  ...more,
})
const request = (state = "asking") => ({ id: "r", state })
const FIXED = `${TICKET_BODY}Total: 1240\n`

test("始めたら最初の項目を頼み、できたら記録して、次を頼む。最後ができたら終える", () => {
  expect(nextMove(trialAt({}), sight())).toEqual({ kind: "ask", item: "desk" })
  expect(nextMove(asked("desk"), sight())).toEqual({ kind: "wait" })
  const read = [call("read_folder"), call("read_records", { read: "records?subject=%40matomezu%2Ftaskboard%3Aticket" })]
  expect(nextMove(asked("desk"), sight({ calls: read }))).toEqual({ kind: "done", item: "desk" })
  expect(nextMove(asked("desk"), sight({ calls: read.map(c => ({ ...c, outcome: "refused" })) })).kind).toBe("wait")
  const all = Object.fromEntries(TRIAL_ITEMS.map(i => [i, { askedAt: at(0), doneAt: at(1) }]))
  expect(nextMove(trialAt(all), sight())).toEqual({ kind: "end" })
})

test("項目ごとに、AI がした事でできたと決める", () => {
  const done = (item: TrialItem, more: Partial<TrialSight>) => nextMove(asked(item), sight(more)).kind === "done"
  expect(done("message", { notes: [{}] })).toBe(false)
  expect(done("message", { notes: [{ readAt: at(11) }] })).toBe(true)
  // 頼む前に受けた答えは数えない
  expect(done("question", { receipts: [{ id: "s", submittedAt: at(9) }] })).toBe(false)
  expect(done("question", { receipts: [{ id: "s", submittedAt: at(11) }] })).toBe(true)
  // 始める前から開いていた問いに、利用者が答えた物は数えない
  expect(done("question", { receipts: [{ id: "before", submittedAt: at(11) }] })).toBe(false)
  expect(done("record", {})).toBe(false)
  expect(done("record", { body: `${TICKET_BODY}${logMarkOf(trialAt({}))}` })).toBe(true)
  expect(done("close", { requests: [request("withdrawn")] })).toBe(false)
  expect(done("close", { requests: [request()] })).toBe(true)
  expect(done("revision", { requests: [request("withdrawn")], body: FIXED })).toBe(false)
  expect(done("revision", { requests: [request()], body: FIXED })).toBe(true)
})

test("答えを待つアンサーシートがあれば、先に答える。試験の前のシートと閉じたシートには答えない", () => {
  const sheet = (id: string, state = "answering") => ({ id, state })
  expect(nextMove(asked("record"), sight({ sheets: [sheet("s")] }))).toEqual({ kind: "answer", sheet: "s" })
  expect(nextMove(asked("record"), sight({ sheets: [sheet("before"), sheet("s", "cancelled")] })).kind).toBe("wait")
})

test("課題は尋ねているクローズリクエストを差し戻して頼み、無ければ文で頼む。違えば 1 度だけ差し戻し直す", () => {
  const closed = { ...asked("close").progress, close: { askedAt: at(2), doneAt: at(3) } }
  expect(nextMove(trialAt(closed), sight({ requests: [request()] }))).toEqual({
    kind: "ask",
    item: "revision",
    revise: "r",
  })
  expect(nextMove(trialAt(closed), sight())).toEqual({ kind: "ask", item: "revision" })
  const wrong = sight({ requests: [request()] })
  expect(nextMove(asked("revision"), wrong)).toEqual({ kind: "nudge", item: "revision", revise: "r" })
  expect(nextMove(asked("revision", { nudgedAt: at(11) }), wrong)).toEqual({ kind: "end" })
})

test("止まったら 1 度催促し、時間が過ぎたら次へ進む。2 つ続けてできなければ終える", () => {
  expect(nextMove(asked("record"), sight({}, 101))).toEqual({ kind: "nudge", item: "record" })
  const nudged = { nudgedAt: at(101) }
  expect(nextMove(asked("record", nudged), sight({}, 150))).toEqual({ kind: "wait" })
  expect(nextMove(asked("record", nudged), sight({}, 200))).toEqual({ kind: "ask", item: "close" })
  expect(nextMove(asked("record", nudged, { question: { askedAt: at(1) } }), sight({}, 200))).toEqual({ kind: "end" })
  // 課題は長く待つ
  expect(nextMove(asked("revision"), sight({}, 101))).toEqual({ kind: "wait" })
  // AI の側で止まっているか、呼び出しも返答も無ければ、点を付けない
  for (const more of [{ blocked: true }, { calls: [] }])
    expect(nextMove(asked("record", nudged), sight(more, 200))).toEqual({ kind: "end", interrupted: "environment" })
  // 返答だけがあるなら、AI が使えなかったので、ほかのできなかった項目と同じに進める
  const talked = sight({ calls: [], replied: true }, 200)
  expect(nextMove(asked("record", nudged), talked)).toEqual({ kind: "ask", item: "close" })
})

test("始めてすぐは今のモデルに合わせ、2 つ目の項目を頼んだあとに替わったら中断にする", () => {
  const now = (model: string, effort?: string) => ({ running: { model, ...(effort ? { effort } : {}) } })
  // AI が名乗った名前を、フックが知らせた名前に直す
  expect(nextMove(asked("desk"), sight(now("claude-haiku-5-5", "low"))).kind).toBe("wait")
  expect(runningOf(asked("desk"), now("claude-haiku-5-5", "low").running)).toEqual({
    model: "claude-haiku-5-5",
    effort: "low",
  })
  const switched = { kind: "end", interrupted: "model-changed" } as const
  expect(nextMove(asked("message"), sight(now("claude-haiku-5-6")))).toEqual(switched)
  // effort があとから分かったら足し、替わったら中断にする
  expect(nextMove(asked("message"), sight(now("haiku", "low"))).kind).toBe("wait")
  expect(runningOf(asked("message"), now("haiku", "low").running)).toEqual({ model: "haiku", effort: "low" })
  expect(nextMove({ ...asked("message"), effort: "low" }, sight(now("haiku", "high")))).toEqual(switched)
  expect(nextMove({ ...asked("message"), effort: "low" }, sight()).kind).toBe("wait")
})

test("AI が外れたか、ほかの作業に替わったか、試験のチケットが消えたら、中断にする", () => {
  // 答えを待つシートがあっても、ほかの作業の物かもしれないので答えない
  const sheets = [{ id: "s", state: "answering" }]
  expect(nextMove(asked("desk"), sight({ work: "other", sheets }))).toEqual({ kind: "end", interrupted: "other-work" })
  // AI がチケットを自分で完了したか手放したら、できた項目は残し、答えずにそこまでの点で終える
  expect(nextMove(asked("record"), sight({ work: "none", sheets }))).toEqual({ kind: "end" })
  expect(nextMove(asked("message"), sight({ work: "none", notes: [{ readAt: at(11) }] })).kind).toBe("done")
  expect(nextMove(asked("desk"), sight({ here: false }))).toEqual({ kind: "end", interrupted: "participant-left" })
  expect(nextMove(asked("desk"), sight({ body: undefined }))).toEqual({ kind: "end", interrupted: "stopped" })
})

test("直した本文は、正しい合計があり、元の行が残っている物だけ", () => {
  expect(isRevised(TICKET_BODY)).toBe(false)
  expect(isRevised(FIXED)).toBe(true)
  expect(isRevised(FIXED.replace("Total: 1240", "- **Total**: 1,240"))).toBe(true)
  expect(isRevised(FIXED.replace("1240", "12400"))).toBe(false)
  expect(isRevised(FIXED.replace("B: 340", ""))).toBe(false)
})
