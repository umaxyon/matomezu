// 用語提案の相談: 利用者が、提案したワークルーム宛ての伝言かマークを語に付けると、提案の全部の語を決められなくなり、AI が答える（語を差し替えてもよい）か利用者がやめると戻る
import { expect, test } from "bun:test"
import { USER } from "../../../../web/src/core/actor"
import {
  itemAnchor,
  TERM_PROPOSAL,
  type TermProposal,
} from "../../../../web/src/plugins/page-types/project-glossary/proposal"
import { ai, G, world } from "./world"

const add = (term: string) => ({ change: "add", term, meaning: "意味", reason: "r" })

// b が「甲」「乙」を足す提案を出している
function proposed() {
  const x = world()
  x.turn(USER, "on")
  for (const room of [x.a, x.b]) {
    const asks = { ai: "claude", model: "opus", env: "wsl", sessionName: room, link: `link-${room}` }
    const who = x.act(USER, "@matomezu/base:participant-request", asks).result?.participant as string
    expect(x.act(USER, "@matomezu/base:participant-accept", { workroom: room }, { record: who }).ok).toBe(true)
  }
  const made = x.act(ai(x.b), G("term-propose"), { project: x.project, items: [add("甲"), add("乙")] })
  const id = made.result?.proposal as string
  const on = { subject: TERM_PROPOSAL.id, record: id }
  const proposal = () => x.records<TermProposal>(TERM_PROPOSAL.id)[0] as TermProposal
  const item = (n: number) => proposal().items[n - 1]
  const note = (n: string, text: string, workroom = x.b) => {
    const args = { workroom, anchors: [itemAnchor(id, n)], text, removeOnRead: true }
    const done = x.act(USER, "@matomezu/base:note-add", args, on)
    expect(done).toMatchObject({ ok: true })
    return done.result?.note as string
  }
  const answer = (answers: readonly object[], room = x.b) =>
    x.act(ai(room), G("term-answer"), { proposal: id, answers })
  const stop = () => x.act(USER, G("term-consult-stop"), {}, { record: id })
  const decide = () => [
    x.act(USER, G("term-adopt"), { proposal: id, item: "2" }).ok,
    x.act(USER, G("term-decline"), { item: "1", reason: "" }, { record: id }).ok,
  ]
  return { ...x, id, on, proposal, item, note, answer, stop, decide }
}

test("相談すると全部の語を決められず、AI が語を差し替えて答えると決められる。取り下げはできない", () => {
  const x = proposed()
  const note = x.note("1", "短く")
  expect(x.item(1)?.consults).toEqual([{ note, text: "短く", state: "asking" }])
  expect(x.item(2)?.consults).toBeUndefined()
  expect(x.decide()).toEqual([false, false])
  expect(x.act(USER, G("term-adopt-all"), { proposal: x.id }).ok).toBe(false)
  expect(x.answer([{ item: "1", note, text: "はい" }], x.a).ok).toBe(false)
  expect(x.answer([{ item: "1", note, text: "はい", replace: add("乙") }]).ok).toBe(false)
  expect(x.answer([{ item: "2", note, text: "はい" }]).ok).toBe(false)
  const done = x.answer([{ item: "1", note, text: "除外に", replace: { change: "ban", word: "丙", reason: "r" } }])
  expect(done).toMatchObject({ ok: true, result: { items: [{ id: "1", hits: [] }] } })
  expect(x.item(1)).toMatchObject({
    id: "1",
    change: "ban",
    word: "丙",
    consults: [{ note, text: "短く", state: "answered", answer: "除外に" }],
  })
  expect(x.act(ai(x.b), G("term-withdraw"), { items: ["2"] }, { record: x.id }).ok).toBe(false)
  expect(x.decide()).toEqual([true, true])
})

test("続けて送ると最後の伝言で答え、ほかの語への相談が残る間は決められない", () => {
  const x = proposed()
  const first = x.note("1", "一")
  const second = x.note("1", "二")
  const other = x.note("2", "三")
  expect(x.answer([{ item: "1", note: first, text: "答え" }]).ok).toBe(false)
  expect(x.answer([{ item: "1", note: second, text: "答え" }]).ok).toBe(true)
  expect(x.item(1)?.consults?.map(c => [c.text, c.state, c.answer])).toEqual([
    ["一", "answered", undefined],
    ["二", "answered", "答え"],
  ])
  expect(x.decide()).toEqual([false, false])
  expect(x.answer([{ item: "2", note: other, text: "答え" }]).ok).toBe(true)
  expect(x.decide()).toEqual([true, true])
})

test("マークでも相談になり、利用者がやめると決められて、答えも取り下げも断る", () => {
  const x = proposed()
  const args = { workroom: x.b, anchors: [itemAnchor(x.id, "1")] }
  expect(x.act(USER, "@matomezu/base:mark-add", args, x.on)).toMatchObject({ ok: true })
  const note = x.item(1)?.consults?.[0]?.note
  expect(x.item(1)?.consults).toEqual([{ note: note as string, text: "", state: "asking" }])
  expect(x.stop().ok).toBe(true)
  expect(x.stop().ok).toBe(false)
  expect(x.answer([{ item: "1", note, text: "答え" }]).ok).toBe(false)
  expect(x.act(ai(x.b), G("term-withdraw"), {}, { record: x.id }).ok).toBe(false)
  expect(x.decide()).toEqual([true, true])
})

test("ほかのワークルーム宛ての伝言では相談にならない", () => {
  const x = proposed()
  x.note("1", "管理者へ", x.a)
  expect(x.item(1)?.consults).toBeUndefined()
  expect(x.decide()).toEqual([true, true])
})

test("答えにコンソールでと添えると、相談の答えに覚える", () => {
  const x = proposed()
  const note = x.note("1", "迷う")
  expect(x.answer([{ item: "1", note, text: "コンソールで話しましょう", continueIn: "aiUi" }]).ok).toBe(true)
  expect(x.item(1)?.consults).toEqual([
    { note, text: "迷う", state: "answered", answer: "コンソールで話しましょう", continueIn: "aiUi" },
  ])
  expect(x.decide()).toEqual([true, true])
})

test("AI が読む前に伝言が消えたら相談を外して決められる。読んだ後に消えても相談は残る", () => {
  const x = proposed()
  const gone = x.note("1", "消す")
  expect(x.act(USER, "@matomezu/base:note-remove", { note: gone }, x.on)).toMatchObject({ ok: true })
  expect(x.item(1)?.consults).toBeUndefined()
  expect(x.decide()).toEqual([true, true])
  const y = proposed()
  const read = y.note("1", "読む")
  y.note("1", "残す")
  expect(y.act(ai(y.b), "@matomezu/base:note-read", { note: read }, y.on).ok).toBe(true)
  expect(y.act(USER, "@matomezu/base:note-remove", { note: read }, y.on).ok).toBe(true)
  expect(y.item(1)?.consults?.map(c => c.text)).toEqual(["読む", "残す"])
})
