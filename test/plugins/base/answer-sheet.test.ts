// アンサーシート（base の種類 answer-sheet）: AI が答えの形を書いたページのタイプのバインダに開き、利用者が答えを貯めて送る・キャンセルする。
// 問うた AI は取り下げられ、利用者が答え始めていれば頼みになる

import { expect, test } from "bun:test"
import { z } from "zod"
import { type Actor, USER } from "../../../web/src/core/actor"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { withChanges } from "../../../web/src/core/folders-changes"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ANSWER_SHEET, type AnswerSheet, OPEN_ANSWER_SHEET } from "../../../web/src/plugins/base/answer-sheet"
import { DRAWING, drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, libraryWith } from "../../support"

// スライドのページのタイプに、答えの形（文字。"gone" は消えた選択肢、答えが無ければ答えていない）を書いた機能台帳
const slide = CORE_CATALOG.pageTypes.get(SLIDE)
if (!slide) throw new Error("no slide")
const CATALOG: CoreCatalog = {
  ...CORE_CATALOG,
  pageTypes: new Map(CORE_CATALOG.pageTypes).set(SLIDE, {
    ...slide,
    answer: {
      schema: z.string(),
      problem: (_c, page, answer) =>
        answer === undefined ? `${page.id} is not answered` : answer === "gone" ? "that choice is gone" : null,
    },
  }),
}

type Done = PerformedIn & { result?: Record<string, unknown>; payloads?: unknown; aiEditTickets?: unknown }

// b2 には、答えの形を書いていないタイプのバインダ（バインダに入れるタイプがスライドのほかに無いので、図面のバインダを手で置く）
function world() {
  const book = testBook("b1", "B", [testBinder("q", "Q", SLIDE, testPage(SLIDE, "q1"), testPage(SLIDE, "q2"))])
  let w: World = {
    ...libraryWith([book, testBook("b2", "B2", [testBinder("d", "D", DRAWING, drawingPage("d1"))])]),
    settings: {},
    annotations: {},
    records: {},
    counters: {},
  }
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: { record: string } | { book: string }) => {
    const done = performIn(w, `@matomezu/base:${action}`, args, on, {
      catalog: CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now: "2026-11-29T00:00:00.000Z",
      today: "2026-11-29",
      actor,
    }) as Done
    if (done.ok)
      w = {
        ...w,
        ...(done.changes ? withChanges(w, done.changes) : {}),
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
      }
    return done
  }
  const room = act(USER, "workroom-add", { name: "桜", bird: "inko" }).result?.workroom as string
  const ai: Actor = { kind: "ai", workroom: { id: room } }
  const sheet = (id: string) => w.records[ANSWER_SHEET.id]?.[id] as AnswerSheet
  const open = () => act(ai, "answer-sheet-open", { book: "b1", binder: "q" })
  const answer = (id: string, page: string, value?: string) =>
    act(
      USER,
      "answer-sheet-answer",
      { book: "b1", page, ...(value === undefined ? {} : { answer: value }) },
      { record: id },
    )
  const settle = (id: string, outcome: string) =>
    act(USER, "answer-sheet-settle", { book: "b1", outcome }, { record: id })
  return { act, ai, room, sheet, open, answer, settle }
}

test("AI が開くと、答えているシートができ、AI 編集チケットが開く。答えると貯まり、送ると問うたワークルームの今の名前へ答えが届いてチケットが閉じる", () => {
  const { act, room, sheet, open, answer, settle } = world()
  const opened = open()
  expect(opened).toMatchObject({ ok: true, aiEditTickets: [{ book: "b1", outcome: "open" }] })
  const id = opened.result?.sheet as string
  expect(sheet(id)).toMatchObject({ book: "b1", binder: "q", workroom: room, state: "answering", answers: {} })
  expect(answer(id, "q1", "A").ok).toBe(true)
  expect(answer(id, "q2", "B").ok).toBe(true)
  expect(sheet(id).answers).toEqual({ q1: "A", q2: "B" })
  act(USER, "workroom-update", { name: "椿" }, { record: room })
  const sent = settle(id, "submitted")
  expect(sent).toMatchObject({ ok: true, aiEditTickets: [{ key: id, outcome: "closed" }] })
  expect(sent.payloads).toEqual([
    { to: { workroom: "椿" }, text: expect.stringContaining(`"page":"q2","title":"ページ 1","answer":"B"`) },
  ])
  expect(sheet(id)).toMatchObject({ state: "submitted", settledAt: expect.any(String) })
  // 閉じたシートは、もう答えも送りもできない
  expect(answer(id, "q1", "C").ok).toBe(false)
})

test("開くのを断る: ワークルームに入っていない者・答えの形を書いていないバインダ・答えているシートのあるバインダ（開いた AI には取り下げを、ほかの AI には待つよう言う）", () => {
  const { act, ai, open } = world()
  expect(act(USER, "answer-sheet-open", { book: "b1", binder: "q" }).ok).toBe(false)
  expect(act(ai, "answer-sheet-open", { book: "b2", binder: "d" })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("take no answers"),
  })
  const id = open().result?.sheet as string
  expect(open()).toMatchObject({ ok: false, detail: expect.stringContaining(`${id} you opened`) })
  // ほかのワークルームの AI には、待つよう言う
  const other = act(USER, "workroom-add", { name: "椿", bird: "inko" }).result?.workroom as string
  expect(act({ kind: "ai", workroom: { id: other } }, "answer-sheet-open", { book: "b1", binder: "q" })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("another workroom"),
  })
})

test("答えを断る: シートのでないブック・バインダの外のページ・形に合わない答え・今の問いに合わない答え。答えを書かなければ消す", () => {
  const { act, open, answer, sheet } = world()
  const id = open().result?.sheet as string
  expect(act(USER, "answer-sheet-answer", { book: "b2", page: "q1", answer: "A" }, { record: id }).ok).toBe(false)
  expect(answer(id, "p9", "A").ok).toBe(false)
  expect(act(USER, "answer-sheet-answer", { book: "b1", page: "q1", answer: 1 }, { record: id })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("not in the shape"),
  })
  expect(answer(id, "q1", "gone")).toMatchObject({ ok: false, detail: "that choice is gone" })
  expect(answer(id, "q1", "A").ok).toBe(true)
  expect(answer(id, "q1").ok).toBe(true)
  expect(sheet(id).answers).toEqual({})
})

test("送るのを断る: 答えていない問いがある・問うたワークルームが無い（キャンセルはでき、チケットは失敗になる）", () => {
  const { act, room, open, answer, settle, sheet } = world()
  const id = open().result?.sheet as string
  answer(id, "q1", "A")
  expect(settle(id, "submitted")).toMatchObject({ ok: false, detail: "q2 is not answered" })
  answer(id, "q2", "B")
  act(USER, "workroom-remove", {}, { record: room })
  expect(settle(id, "submitted")).toMatchObject({ ok: false, detail: expect.stringContaining("only be cancelled") })
  expect(settle(id, "cancelled")).toMatchObject({ ok: true, aiEditTickets: [{ key: id, outcome: "failed" }] })
  expect(sheet(id).state).toBe("cancelled")
})

test("取り下げ: 答えていなければすぐ取り下がって開き直せる。答え始めていれば頼みになり、利用者が応じるか、断って答え続ける。問うた AI のほかは取り下げられない", () => {
  const { act, ai, open, answer, settle, sheet } = world()
  const first = open().result?.sheet as string
  expect(act({ kind: "ai", workroom: { id: "other" } }, "answer-sheet-withdraw", {}, { record: first }).ok).toBe(false)
  expect(act(ai, "answer-sheet-withdraw", {}, { record: first })).toMatchObject({
    ok: true,
    result: { withdrawn: true },
  })
  expect(sheet(first).state).toBe("withdrawn")
  const second = open().result?.sheet as string
  answer(second, "q1", "A")
  expect(act(ai, "answer-sheet-withdraw", {}, { record: second })).toMatchObject({
    ok: true,
    result: { withdrawn: false },
  })
  expect(sheet(second)).toMatchObject({ state: "answering", withdrawAsked: expect.any(String) })
  const kept = act(USER, "answer-sheet-keep", {}, { record: second })
  expect(kept.payloads).toEqual([
    { to: { workroom: "桜" }, text: expect.stringContaining("keeps answering"), noRecipient: "skip" },
  ])
  expect(sheet(second).withdrawAsked).toBeUndefined()
  // 頼まれていなければ、応じられない
  expect(settle(second, "withdrawn").ok).toBe(false)
  act(ai, "answer-sheet-withdraw", {}, { record: second })
  expect(settle(second, "withdrawn")).toMatchObject({ ok: true, aiEditTickets: [{ key: second, outcome: "closed" }] })
  expect(sheet(second)).toMatchObject({ state: "withdrawn", answers: {} })
  expect(act(ai, "answer-sheet-withdraw", {}, { record: second })).toMatchObject({
    ok: false,
    detail: "the sheet is already withdrawn",
  })
})

test("答えているシートのあるバインダは、ブックごとゴミ箱に入れても、バインダを消しても、ほかのブックへ動かしても止まる。決着したら消せる", () => {
  const { act, open, settle } = world()
  const id = open().result?.sheet as string
  expect(act(USER, "entry-trash", { entry: "b1" })).toMatchObject({
    ok: false,
    reason: "denied",
    permission: OPEN_ANSWER_SHEET.id,
  })
  expect(act(USER, "binder-remove", { binder: "q" }, { book: "b1" })).toMatchObject({
    ok: false,
    reason: "denied",
    permission: OPEN_ANSWER_SHEET.id,
  })
  expect(act(USER, "entry-move", { entry: "q", into: "b2" })).toMatchObject({
    ok: false,
    reason: "denied",
    permission: OPEN_ANSWER_SHEET.id,
  })
  expect(settle(id, "cancelled")).toMatchObject({ ok: true })
  expect(act(USER, "binder-remove", { binder: "q" }, { book: "b1" })).toMatchObject({ ok: true })
})
