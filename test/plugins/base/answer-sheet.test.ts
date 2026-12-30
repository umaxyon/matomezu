// アンサーシート（base の種類 answer-sheet）: AI がクエスチョン（答えの形を書いたページのタイプのバインダ）に開き、利用者が答えを貯めてサブミット・キャンセルする。
// 問うた AI は、利用者が答え始める前だけ取り下げられる。答えている間のクエスチョンは、ブックから無くせず、AI が変えられない

import { expect, test } from "bun:test"
import { z } from "zod"
import { type Actor, PAIRED_HOST, USER, VISITOR } from "../../../web/src/core/actor"
import { assetsInUse } from "../../../web/src/core/assets"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { TRASH_ID } from "../../../web/src/core/folders"
import { idInText } from "../../../web/src/core/id-in-text"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import {
  ANSWER_RECEIPT,
  ANSWER_SHEET,
  ANSWERING_BINDER,
  type AnswerReceipt,
  type AnswerSheet,
  CONSULT_MARK,
  consultStage,
  FOLLOW_CONSULT_ASK,
  FOLLOW_CONSULT_SEEN,
  latestSheet,
  NO_ANSWER,
  NO_ANSWER_SHEET,
  NO_PROBLEM,
  QUESTION_BY_AI,
  type SheetConsult,
} from "../../../web/src/plugins/base/answer-sheet"
import { QUESTION_MAIL, questionMailState } from "../../../web/src/plugins/base/answer-sheet/question-mail"
import { mailsInOrder } from "../../../web/src/plugins/base/mail/mail"
import { shownOf } from "../../../web/src/plugins/base/mail/shown"
import { MAIL } from "../../../web/src/plugins/base/mail/subject"
import { AI_WRITTEN } from "../../../web/src/plugins/base/pages"
import { WORKROOM } from "../../../web/src/plugins/base/participant"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket"
import { DRAWING, drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { actionCtx, CORE_CATALOG, libraryWith, sequence, unmarked } from "../../support"
import { fullProject, fullTicket } from "../../taskboard-fixtures"
import { afterAction } from "../../world"

// スライドのページのタイプに、答えの形（文字。"gone" は消えた選択肢、答えが無ければ答えていない。AI には頭にページの id を付けて送る）を書いた機能台帳
const slide = CORE_CATALOG.pageTypes.get(SLIDE)
if (!slide) throw new Error("no slide")
const CATALOG: CoreCatalog = {
  ...CORE_CATALOG,
  pageTypes: new Map(CORE_CATALOG.pageTypes).set(SLIDE, {
    ...slide,
    answer: {
      schema: z.string(),
      problem: (_c, page, answer) =>
        answer === NO_ANSWER ? `${page.id} is not answered` : answer === "gone" ? "that choice is gone" : NO_PROBLEM,
      aiAnswer: (page, answer) => `${page.id}:${answer}`,
      // 「img:」で始まる答えは、その後ろのアセットを指す
      assetsOf: answer => (typeof answer === "string" && answer.startsWith("img:") ? [answer.slice(4)] : []),
    },
  }),
}

type Done = PerformedIn & { result?: Record<string, unknown>; payloads?: unknown; aiEditTickets?: unknown }

// b2 には、答えの形を書いていないタイプのバインダ（バインダに入れるタイプがスライドのほかに無いので、図面のバインダを手で置く）
function world() {
  const book = testBook("b1", "B", [
    testBinder("q", "Q", SLIDE, testPage(SLIDE, "q1", { title: "Q1" }), testPage(SLIDE, "q2", { title: "Q2" })),
  ])
  const library = libraryWith([book, testBook("b2", "B2", [testBinder("d", "D", DRAWING, drawingPage("d1"))])])
  let w: World = {
    ...library,
    folders: { ...library.folders, [TRASH_ID]: { folderRole: "trash", id: TRASH_ID, lineup: [] } },
    settings: {},
    annotations: {},
    records: {},
    counters: {},
  }
  const newId = sequence()
  const act = (
    actor: Actor,
    action: string,
    args: unknown,
    on?: { record: string } | { book: string } | { page: string },
  ) => {
    const done = performIn(
      w,
      action.startsWith("@") ? action : `@matomezu/base:${action}`,
      args,
      on,
      actionCtx({ catalog: CATALOG, lang: "ja", newId, now: "2026-11-29T00:00:00.000Z", actor }),
    ) as Done
    if (done.ok) w = afterAction(w, done)
    return done
  }
  const room = act(USER, "workroom-add", { name: "桜", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
  const ai: Actor = { kind: "ai", workroom: { id: room } }
  const sheet = (id: string) => w.records[ANSWER_SHEET.id]?.[id] as AnswerSheet
  const receipt = (id: string) => w.records[ANSWER_RECEIPT.id]?.[id] as AnswerReceipt | undefined
  const open = () => act(ai, "answer-sheet-open", { book: "b1", binder: "q" })
  const answer = (id: string, page: string, value?: string) =>
    act(
      USER,
      "answer-sheet-answer",
      { book: "b1", page, ...(value === undefined ? {} : { answer: value }) },
      { record: id },
    )
  const settle = (id: string, outcome: string) => act(USER, "answer-sheet-settle", { sheet: id, book: "b1", outcome })
  // 決着したシートを n 件、クエスチョン q に足す（テストの用意）
  const settled = (n: number) => {
    const sheets = Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        `old${i}`,
        {
          id: `old${i}`,
          book: "b1",
          binder: "q",
          pageType: SLIDE,
          workroom: room,
          state: "cancelled",
          answers: {},
          openedAt: "2026-11-28T00:00:00.000Z",
          settledAt: "2026-11-28T00:00:00.000Z",
        },
      ]),
    )
    w = { ...w, records: { ...w.records, [ANSWER_SHEET.id]: { ...w.records[ANSWER_SHEET.id], ...sheets } } }
  }
  const count = () => Object.keys(w.records[ANSWER_SHEET.id] ?? {}).length
  const mails = () => mailsInOrder(Object.values(w.records[MAIL.id] ?? {}))
  // 参加した AI に添える文（ANSWER_SHEET と ANSWER_RECEIPT の aiJoinedWorkroom）
  const joined = (workroom: string) =>
    ANSWER_SHEET.aiJoinedWorkroom?.(
      workroom,
      readerOf(CATALOG, sourceOf(w.records), ANSWER_SHEET.aiJoinedWorkroomReads ?? []),
    )
  const joinedReceipts = (workroom: string) =>
    ANSWER_RECEIPT.aiJoinedWorkroom?.(
      workroom,
      readerOf(CATALOG, sourceOf(w.records), ANSWER_RECEIPT.aiJoinedWorkroomReads ?? []),
    )
  // 控え n 件を、ワークルーム of の物として足す（テストの用意。開いた時点は i 番目ほど新しい）
  const receipts = (n: number, of: string) => {
    const made = Object.fromEntries(
      Array.from({ length: n }, (_, i): [string, AnswerReceipt] => [
        `r${i}`,
        {
          id: `r${i}`,
          book: "b1",
          title: "Q",
          workroom: of,
          answers: {},
          sent: [],
          pages: [],
          openedAt: `2026-11-28T00:0${i}:00.000Z`,
          submittedAt: `2026-11-28T00:0${i}:00.000Z`,
        },
      ]),
    )
    w = { ...w, records: { ...w.records, [ANSWER_RECEIPT.id]: { ...w.records[ANSWER_RECEIPT.id], ...made } } }
  }
  const binderIn = (book: string, binder: string) =>
    (w.folders[book] as { lineup: { id: string }[] } | undefined)?.lineup.some(e => e.id === binder) ?? false
  return {
    act,
    ai,
    room,
    sheet,
    receipt,
    open,
    answer,
    settle,
    settled,
    count,
    mails,
    joined,
    joinedReceipts,
    receipts,
    binderIn,
    records: () => w.records,
    // ワークルームの今の作業を、プロジェクト p1（プレフィクス M-）の番号 549 のチケット t1 にする（テストの用意）
    working: (name: string) => {
      const rooms = w.records[WORKROOM.id] ?? {}
      w = {
        ...w,
        records: {
          ...w.records,
          [WORKROOM.id]: { ...rooms, [room]: { ...(rooms[room] as object), work: { subject: TICKET.id, id: "t1" } } },
          [PROJECT.id]: { p1: fullProject({ id: "p1", prefix: "M-" }) },
          [TICKET.id]: { t1: fullTicket({ id: "t1", project: "p1", number: 549, name }) },
        },
      }
    },
    putSheet: (one: AnswerSheet) => {
      w = { ...w, records: { ...w.records, [ANSWER_SHEET.id]: { ...w.records[ANSWER_SHEET.id], [one.id]: one } } }
    },
  }
}

test("AI が開くと、答えているシートができ、AI 編集チケットが開く。答えると貯まり、サブミットすると問うたワークルームの今の名前へ答えが届いてチケットが閉じ、シートとクエスチョンは消えて、同じ id のアンサー控えに答えとクエスチョンのページの写しが残る", () => {
  const { act, ai, room, sheet, receipt, open, answer, settle, binderIn } = world()
  const opened = open()
  expect(opened).toMatchObject({ ok: true, aiEditTickets: [{ book: "b1", outcome: "open" }] })
  const id = opened.result?.sheet as string
  expect(sheet(id)).toMatchObject({ book: "b1", binder: "q", workroom: room, state: "answering", answers: {} })
  expect(answer(id, "q1", "A").ok).toBe(true)
  expect(answer(id, "q2", "B").ok).toBe(true)
  expect(sheet(id).answers).toEqual({ q1: "A", q2: "B" })
  act(USER, "workroom-update", { name: "椿" }, { record: room })
  const sent = settle(id, "submitted")
  expect(sent).toMatchObject({
    ok: true,
    aiEditTickets: [{ subject: ANSWER_SHEET.id, book: "b1", key: id, outcome: "closed" }],
  })
  expect(
    (sent.payloads as { text: string }[] | undefined)?.map((p): object => ({
      ...p,
      text: unmarked(p.text),
    })),
  ).toEqual([
    {
      plugin: "@matomezu/base",
      to: { workroom: "椿" },
      text: expect.stringContaining(`"page":"q2","title":"Q2","answer":"q2:B"`),
    },
  ])
  // シートとクエスチョンは消え、送った答え（届いた文と同じ並び）と答えたままの答えと、クエスチョンのページの写しをアンサー控えに残す
  expect(sheet(id)).toBeUndefined()
  expect(binderIn("b1", "q")).toBe(false)
  const kept = receipt(id)
  expect(kept?.pages.map(p => [p.id, p.title])).toEqual([
    ["q1", "Q1"],
    ["q2", "Q2"],
  ])
  expect(kept).toMatchObject({
    id,
    book: "b1",
    title: "Q",
    workroom: room,
    answers: { q1: "A", q2: "B" },
    openedAt: expect.any(String),
    submittedAt: expect.any(String),
  })
  expect(unmarked((sent.payloads as { text: string }[])[0]?.text ?? "")).toContain(JSON.stringify(kept?.sent))
  // サブミットしたシートは、もう答えも送りも取り下げもできない
  expect(answer(id, "q1", "C").ok).toBe(false)
  expect(act(ai, "answer-sheet-withdraw", {}, { record: id })).toMatchObject({ ok: false, reason: "no-record" })
})

test("問うたワークルームに今の作業があれば、クエスチョン郵便は開いた時点の作業の番号と題を持ち、郵便箱の本文に出す。無ければ持たず、本文も無い", () => {
  const idle = world()
  idle.open()
  const t = (key: string) => key
  expect(idle.mails().map(m => [(m.props as { workTitle?: string }).workTitle, shownOf(CATALOG, m, t)?.body])).toEqual([
    [undefined, ""],
  ])
  const busy = world()
  busy.working("郵便に課題を出す")
  busy.open()
  busy.working("名前を変えた")
  expect(busy.mails().map(m => [(m.props as { workTitle?: string }).workTitle, shownOf(CATALOG, m, t)?.body])).toEqual([
    ["M-0549 郵便に課題を出す", "M-0549 郵便に課題を出す"],
  ])
})

test("開くと、同じ書き込みでクエスチョンの最初のページを指すクエスチョン郵便が届く。取り下げて開き直すと、新しいシートの郵便がもう 1 通届く", () => {
  const { act, ai, open, mails } = world()
  const first = open().result?.sheet as string
  expect(mails()).toEqual([
    expect.objectContaining({
      mail: QUESTION_MAIL.id,
      from: "桜",
      senderKind: "ai",
      to: { book: "b1", page: "q1" },
      props: { sheet: first, title: "Q" },
      order: 1,
    }),
  ])
  act(ai, "answer-sheet-withdraw", {}, { record: first })
  const second = open().result?.sheet as string
  expect(mails().map(m => [m.order, (m.props as { sheet: string }).sheet])).toEqual([
    [1, first],
    [2, second],
  ])
})

test("サブミットすると、同じ書き込みで、そのシートのクエスチョン郵便の行き先だけを外す（キャンセルしたシートの郵便は行き先のまま）", () => {
  const { open, answer, settle, mails } = world()
  const first = open().result?.sheet as string
  settle(first, "cancelled")
  const sent = open().result?.sheet as string
  answer(sent, "q1", "A")
  answer(sent, "q2", "B")
  expect(settle(sent, "submitted").ok).toBe(true)
  expect(mails().map(m => [(m.props as { sheet: string }).sheet, m.to])).toEqual([
    [first, { book: "b1", page: "q1" }],
    [sent, undefined],
  ])
})

test("クエスチョン郵便の行の印: 答えている間は行き先を見るまで未開封、見たら回答中。閉じたシートはその状態、シートが無ければ消えた", () => {
  const sheet = (state: AnswerSheet["state"]): AnswerSheet => ({
    id: "s",
    book: "b",
    binder: "q",
    pageType: "@matomezu/question:question",
    workroom: "r",
    state,
    answers: {},
    openedAt: "2026-11-29T00:00:00.000Z",
  })
  const seen = { visitedAt: "2026-11-29T00:00:00.000Z" }
  expect(questionMailState(sheet("answering"), {})).toBe("not-opened")
  expect(questionMailState(sheet("answering"), seen)).toBe("answering")
  const kept: AnswerReceipt = {
    id: "s",
    book: "b",
    title: "Q",
    workroom: "r",
    answers: {},
    sent: [],
    pages: [],
    openedAt: "2026-11-29T00:00:00.000Z",
    submittedAt: "2026-11-29T01:00:00.000Z",
  }
  expect(questionMailState(kept, {})).toBe("submitted")
  expect(questionMailState(sheet("cancelled"), seen)).toBe("cancelled")
  expect(questionMailState(sheet("withdrawn"), {})).toBe("withdrawn")
  expect(questionMailState(undefined, seen)).toBe("gone")
})

test("開くのを断る: ワークルームに入っていない者・答えの形を書いていないバインダ・答えているシートのあるバインダ（開いた AI には取り下げを、ほかの AI には待つよう言う）", () => {
  const { act, ai, open } = world()
  expect(act(USER, "answer-sheet-open", { book: "b1", binder: "q" }).ok).toBe(false)
  expect(act(ai, "answer-sheet-open", { book: "b2", binder: "d" })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("take no answers"),
  })
  const id = open().result?.sheet as string
  const again = open()
  expect(again).toMatchObject({ ok: false })
  expect(unmarked((again as { detail: string }).detail)).toContain(`${id} you opened`)
  // ほかのワークルームの AI には、待つよう言う
  const other = act(USER, "workroom-add", { name: "椿", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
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

test("サブミットを断る: 答えていないクエスチョンのページがある・問うたワークルームが無い（キャンセルはでき、送らずにチケットが閉じる）", () => {
  const { act, room, open, answer, settle, sheet } = world()
  const id = open().result?.sheet as string
  answer(id, "q1", "A")
  expect(settle(id, "submitted")).toMatchObject({ ok: false, detail: "q2 is not answered" })
  answer(id, "q2", "B")
  act(USER, "workroom-remove", {}, { record: room })
  expect(settle(id, "submitted")).toMatchObject({ ok: false, detail: expect.stringContaining("only be cancelled") })
  const cancelled = settle(id, "cancelled")
  expect(cancelled).toMatchObject({ ok: true, aiEditTickets: [{ key: id, outcome: "closed" }] })
  expect(cancelled.payloads).toBeUndefined()
  expect(sheet(id).state).toBe("cancelled")
})

test("キャンセルすると、問うたワークルームの今の名前へ取り消したと届き、チケットが閉じる", () => {
  const { act, room, open, settle } = world()
  const id = open().result?.sheet as string
  act(USER, "workroom-update", { name: "椿" }, { record: room })
  const cancelled = settle(id, "cancelled")
  expect(cancelled).toMatchObject({ ok: true, aiEditTickets: [{ key: id, outcome: "closed" }] })
  expect(
    (cancelled.payloads as { text: string }[] | undefined)?.map((p): object => ({
      ...p,
      text: unmarked(p.text),
    })),
  ).toEqual([
    {
      plugin: "@matomezu/base",
      to: { workroom: "椿" },
      text: expect.stringContaining(`cancelled answer sheet ${id}`),
      noRecipient: "skip",
    },
  ])
})

test("参加した AI に、そのワークルームが開いて答えを待つシートを添える（相談されていれば、そう添える）。ほかのワークルームの物と、閉じた物は添えない", () => {
  const { act, room, open, settle, joined, putSheet, sheet } = world()
  const id = open().result?.sheet as string
  const other = act(USER, "workroom-add", { name: "椿", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
  expect(unmarked(joined(room) ?? "")).toContain(`sheet ${id}: question binder q in book b1`)
  expect(joined(room)).not.toContain("answer-sheet-consult-answer")
  expect(joined(other)).toBeUndefined()
  putSheet({ ...sheet(id), consults: [{ page: "q1", note: "n1", text: "x", state: "asking" }] })
  expect(joined(room)).toContain("the user asks you about it")
  settle(id, "cancelled")
  expect(joined(room)).toBeUndefined()
})

test("取り下げ: 答え始める前なら取り下がり、開き直せる。答え始めていれば・閉じていれば断る。問うた AI のほかは取り下げられない", () => {
  const { act, ai, open, answer, sheet } = world()
  const first = open().result?.sheet as string
  expect(act({ kind: "ai", workroom: { id: "other" } }, "answer-sheet-withdraw", {}, { record: first }).ok).toBe(false)
  expect(act(ai, "answer-sheet-withdraw", {}, { record: first })).toMatchObject({
    ok: true,
    aiEditTickets: [{ key: first, outcome: "closed" }],
  })
  expect(sheet(first).state).toBe("withdrawn")
  expect(act(ai, "answer-sheet-withdraw", {}, { record: first })).toMatchObject({
    ok: false,
    detail: "the sheet is already withdrawn",
  })
  const second = open().result?.sheet as string
  answer(second, "q1", "A")
  expect(act(ai, "answer-sheet-withdraw", {}, { record: second })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("started answering"),
  })
  expect(sheet(second)).toMatchObject({ state: "answering", answers: { q1: "A" } })
})

test("答えているシートのあるクエスチョンは、ブックごとゴミ箱に入れても、バインダを消しても、ほかのブックへ動かしても止まる。キャンセルしたら消せる", () => {
  const { act, open, settle } = world()
  const id = open().result?.sheet as string
  expect(act(USER, "entry-trash", { entry: "b1" })).toMatchObject({
    ok: false,
    reason: "denied",
    permission: ANSWERING_BINDER.id,
  })
  expect(act(USER, "binder-remove", { binder: "q" }, { book: "b1" })).toMatchObject({
    ok: false,
    reason: "denied",
    permission: ANSWERING_BINDER.id,
  })
  expect(act(USER, "entry-move", { entry: "q", into: "b2" })).toMatchObject({
    ok: false,
    reason: "denied",
    permission: ANSWERING_BINDER.id,
  })
  expect(settle(id, "cancelled")).toMatchObject({ ok: true })
  expect(act(USER, "binder-remove", { binder: "q" }, { book: "b1" })).toMatchObject({ ok: true })
})

test("答えているシートのあるクエスチョンのページは、AI が変えられない。取り下げたあとは AI も変えられる", () => {
  const { act, ai, open } = world()
  const id = open().result?.sheet as string
  const rename = (actor: Actor, title: string) => act(actor, "page-update", { title }, { page: "q1" })
  expect(rename(ai, "AI")).toMatchObject({ ok: false, reason: "denied", permission: ANSWERING_BINDER.id })
  act(ai, "answer-sheet-withdraw", {}, { record: id })
  expect(rename(ai, "AI").ok).toBe(true)
})

test("答えの形を書いたタイプのページは、利用者が作れず、名前も中身も変えられず、1 枚ずつは消せない。AI はできる", () => {
  const { act, ai } = world()
  const add = (actor: Actor) =>
    act(actor, "page-add", { type: SLIDE, title: "足す", into: { binder: "q" } }, { book: "b1" })
  const denied = { ok: false, reason: "denied", permission: QUESTION_BY_AI.id }
  // 作るのは AI 書きのタイプの認可ステップが止める（答えの形を書いたタイプは AI 書きのタイプ）
  const notMade = { ok: false, reason: "denied", permission: AI_WRITTEN.id }
  expect(add(USER)).toMatchObject(notMade)
  expect(act(USER, "page-add", { type: SLIDE, into: { newBinder: "新" } }, { book: "b1" })).toMatchObject(notMade)
  expect(act(USER, "page-update", { title: "利用者" }, { page: "q1" })).toMatchObject(denied)
  expect(act(USER, "binder-update", { binder: "q", title: "改名" }, { book: "b1" })).toMatchObject(denied)
  expect(act(USER, "page-remove", { page: "q2" }, { book: "b1" })).toMatchObject(denied)
  expect(add(ai).ok).toBe(true)
  expect(act(ai, "page-update", { title: "AI" }, { page: "q1" }).ok).toBe(true)
  expect(act(ai, "binder-update", { binder: "q", title: "改名" }, { book: "b1" }).ok).toBe(true)
})

test("クエスチョンのシートのうち画面に見せるのは、一番あとに開いた物（決着した物も残る）。無ければ NO_ANSWER_SHEET", () => {
  const sheetAt = (id: string, openedAt: string): AnswerSheet => ({
    id,
    book: "b",
    binder: "q",
    pageType: "@matomezu/question:question",
    workroom: "r",
    state: "cancelled",
    answers: {},
    openedAt,
  })
  expect(latestSheet([])).toBe(NO_ANSWER_SHEET)
  const last = sheetAt("s3", "2026-11-30T02:00:00.000Z")
  expect(latestSheet([sheetAt("s1", "2026-11-30T00:00:00.000Z"), last])).toBe(last)
})

test("参加した AI に、そのワークルームがサブミットを受けたアンサー控えを新しい順に 3 件と、残りの件数を添える。ほかのワークルームの物は添えない", () => {
  const { act, room, joinedReceipts, receipts } = world()
  const other = act(USER, "workroom-add", { name: "椿", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
  expect(joinedReceipts(room)).toBeUndefined()
  receipts(4, room)
  const text = unmarked(joinedReceipts(room) ?? "")
  expect(text).toContain(`kind ${ANSWER_RECEIPT.id}`)
  expect(["r3", "r2", "r1"].map(id => text.includes(`- ${id}: "Q"`))).toEqual([true, true, true])
  expect(text).not.toContain("- r0:")
  expect(text).toContain("(1 older)")
  expect(joinedReceipts(other)).toBeUndefined()
})

test("ゴミ箱から完全に消すと、消えたクエスチョンのシートも同じ書き込みで消える（ゴミ箱に入れただけなら残る）", () => {
  const { act, sheet, open, settle } = world()
  const id = open().result?.sheet as string
  settle(id, "cancelled")
  expect(act(USER, "entry-trash", { entry: "b1" }).ok).toBe(true)
  expect(sheet(id)).toMatchObject({ state: "cancelled" })
  expect(act(USER, "entry-purge", { entries: ["b1"] }).ok).toBe(true)
  expect(sheet(id)).toBeUndefined()
})

test("ゴミ箱を空にしても、消えたクエスチョンのシートが消える", () => {
  const { act, sheet, open, settle } = world()
  const id = open().result?.sheet as string
  settle(id, "cancelled")
  act(USER, "entry-trash", { entry: "b1" })
  expect(act(USER, "trash-empty", {}).ok).toBe(true)
  expect(sheet(id)).toBeUndefined()
})

test("サブミットすると、同じクエスチョンのほかのシート（キャンセルした物）もクエスチョンと一緒に消える。控えはブックが完全に消えたとき消える（core が boundEntry で消す）", () => {
  const { act, sheet, receipt, open, answer, settle } = world()
  const id = open().result?.sheet as string
  settle(id, "cancelled")
  const sent = open().result?.sheet as string
  answer(sent, "q1", "A")
  answer(sent, "q2", "B")
  expect(settle(sent, "submitted").ok).toBe(true)
  expect(sheet(id)).toBeUndefined()
  expect(receipt(sent)).toBeDefined()
  expect(act(USER, "entry-trash", { entry: "b1" }).ok).toBe(true)
  expect(receipt(sent)).toBeDefined()
  expect(act(USER, "entry-purge", { entries: ["b1"] }).ok).toBe(true)
  expect(receipt(sent)).toBeUndefined()
})

test("結び付くシートは、RECORDS_MAX を超えても 1 回の書き込みで全部消える", () => {
  const { act, settled, count } = world()
  settled(300)
  expect(count()).toBe(300)
  expect(act(USER, "binder-remove", { binder: "q" }, { book: "b1" }).ok).toBe(true)
  expect(count()).toBe(0)
})

test("答えが指す画像（タイプの answer.assetsOf）を、答えているシートも控えも数え、起動したときの掃除で残す。AI に送る答えには images として id を添える", () => {
  const { open, answer, settle, sheet, receipt, records } = world()
  const id = open().result?.sheet as string
  expect(sheet(id).pageType).toBe(SLIDE)
  expect(answer(id, "q1", "img:aaa").ok).toBe(true)
  expect(answer(id, "q2", "B").ok).toBe(true)
  expect(ANSWER_SHEET.assetsOf?.(sheet(id), CATALOG)).toEqual(["aaa"])
  expect(assetsInUse(CATALOG, [], {}, records(), [])).toEqual({ ids: ["aaa"], sure: true })
  const sent = settle(id, "submitted")
  const kept = receipt(id)
  expect(kept?.sent).toEqual([
    { page: "q1", title: "Q1", answer: "q1:img:aaa", images: ["aaa"] },
    { page: "q2", title: "Q2", answer: "q2:B" },
  ])
  expect(ANSWER_RECEIPT.assetsOf?.(kept, CATALOG)).toEqual(["aaa"])
  // 送る文の中の画像の id は、ページの id と同じく AI に見せる id の印で囲む（常駐が先頭 8 文字に縮める）
  const text = (sent.payloads as { text: string }[])[0]?.text ?? ""
  expect(text).toContain(`"images":["${idInText("aaa")}"]`)
})

test("機能台帳に無いタイプのシートは、答えの画像を数えられないので、掃除を止める（sure が false）", () => {
  const { open, sheet, putSheet, records } = world()
  const id = open().result?.sheet as string
  putSheet({ ...sheet(id), pageType: "@foo/gone:gone", answers: { q1: "img:aaa" } })
  expect(assetsInUse(CATALOG, [], {}, records(), []).sure).toBe(false)
})

// 相談 consults を持たせたシート id（既定は、q1 への読んでいない相談 n1 が 1 つ）
const consulted = (t: ReturnType<typeof world>, id: string, ...consults: SheetConsult[]) =>
  t.putSheet({ ...t.sheet(id), consults: consults.length > 0 ? consults : [consult("n1")] })
const consult = (note: string, state: SheetConsult["state"] = "asking", page = "q1"): SheetConsult => ({
  page,
  note,
  text: "x",
  state,
})
const refused = { ok: false, reason: "refused" }
const declined = refused

test("相談の段: 答えを待つ間（読んでいない・読んだ）とコンソールで話している間は、利用者は答えられず、サブミットもできない（キャンセルはできる）", () => {
  for (const state of ["asking", "seen", "talking"] as const) {
    const t = world()
    const id = t.open().result?.sheet as string
    t.answer(id, "q1", "a")
    consulted(t, id, consult("n0", "answered"), consult("n1", state))
    expect(consultStage(t.sheet(id))).toBe(state === "asking" ? "asked" : state)
    expect(t.answer(id, "q2", "b")).toMatchObject(refused)
    t.putSheet({ ...t.sheet(id), answers: { q1: "a", q2: "b" } })
    expect(t.settle(id, "submitted")).toMatchObject(refused)
    expect(t.settle(id, "cancelled").ok).toBe(true)
  }
  for (const state of ["answered", "stopped"] as const) {
    const t = world()
    const id = t.open().result?.sheet as string
    consulted(t, id, consult("n1", state))
    expect(consultStage(t.sheet(id))).toBe("none")
    expect(t.answer(id, "q1", "a").ok).toBe(true)
  }
})

test("相談されていても、問うた AI が変えられるのはページのタイプのフィールドだけ（名前・設定は変えられない）。ほかのワークルームの AI は何も変えられない", () => {
  const t = world()
  const id = t.open().result?.sheet as string
  t.answer(id, "q1", "a")
  const paint = (actor: Actor) =>
    t.act(actor, "page-update", { settings: { "@matomezu/base:page-paper-color": "#ffeedd" } }, { page: "q1" })
  const denied = { ok: false, reason: "denied", permission: ANSWERING_BINDER.id }
  consulted(t, id)
  const other = t.act(USER, "workroom-add", { name: "梅", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
  expect(paint({ kind: "ai", workroom: { id: other } })).toMatchObject(denied)
  expect(paint(t.ai)).toMatchObject(denied)
  expect(t.act(t.ai, "page-update", { title: "AI" }, { page: "q1" })).toMatchObject(denied)
})

test("答える: 問うた AI だけが、答えを待つ相談に答えられ、答えると下りてまた答えられる。答えを待つ相談を残すと断る。コンソールでと添えると話している段になる", () => {
  const t = world()
  const id = t.open().result?.sheet as string
  const ans = (actor: Actor, ...answers: { note: string; text: string; continueIn?: "aiUi" }[]) =>
    t.act(actor, "answer-sheet-consult-answer", { answers }, { record: id })
  expect(ans(t.ai, { note: "n1", text: "a" }).ok).toBe(false)
  consulted(t, id, consult("n1"), consult("n2", "seen", "q2"))
  const other = t.act(USER, "workroom-add", { name: "梅", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
  for (const actor of [{ kind: "ai", workroom: { id: other } } as const, USER, VISITOR, PAIRED_HOST])
    expect(ans(actor, { note: "n1", text: "a" }, { note: "n2", text: "b" }).ok).toBe(false)
  expect(ans(t.ai, { note: "n1", text: "a" })).toMatchObject(declined)
  expect(ans(t.ai, { note: "n9", text: "a" }, { note: "n1", text: "a" }, { note: "n2", text: "b" })).toMatchObject(
    declined,
  )
  expect(ans(t.ai, { note: "n1", text: "a" }, { note: "n2", text: "b", continueIn: "aiUi" }).ok).toBe(true)
  expect(t.sheet(id).consults).toEqual([
    { ...consult("n1", "answered"), replies: [{ text: "a" }] },
    { ...consult("n2", "talking", "q2"), replies: [{ text: "b", continueIn: "aiUi" }] },
  ])
  expect(consultStage(t.sheet(id))).toBe("talking")
  // 話している相談に、AI がもう一度答えると下りる
  expect(ans(t.ai, { note: "n2", text: "c" }).ok).toBe(true)
  expect(t.sheet(id).consults?.[1]).toEqual({
    ...consult("n2", "answered", "q2"),
    replies: [{ text: "b", continueIn: "aiUi" }, { text: "c" }],
  })
  expect(consultStage(t.sheet(id))).toBe("none")
  expect(t.answer(id, "q1", "a").ok).toBe(true)
})

test("答える: 話している伝言を送り直した後は、一番新しい相談に答えが足され、同じ伝言の古い相談は答えたことになる。もう一度コンソールでと添えると、新しい方だけが話している段になる", () => {
  const old = { ...consult("n1", "talking"), replies: [{ text: "a", continueIn: "aiUi" as const }] }
  for (const state of ["asking", "seen"] as const)
    for (const continueIn of [undefined, "aiUi"] as const) {
      const t = world()
      const id = t.open().result?.sheet as string
      consulted(t, id, old, old, consult("n2", "talking"), consult("n1", state))
      const reply = { text: "b", ...(continueIn ? { continueIn } : {}) }
      const answers = [{ note: "n1", ...reply }]
      expect(t.act(t.ai, "answer-sheet-consult-answer", { answers }, { record: id }).ok).toBe(true)
      expect(t.sheet(id).consults).toEqual([
        { ...old, state: "answered" },
        { ...old, state: "answered" },
        consult("n2", "talking"),
        { ...consult("n1", continueIn ? "talking" : "answered"), replies: [reply] },
      ])
    }
})

test("やめる: 利用者だけが、答えを待つ相談をやめ（stopped）、話している相談を終える（answered）。相談が無ければ断る", () => {
  const t = world()
  const id = t.open().result?.sheet as string
  const stop = (actor: Actor) => t.act(actor, "answer-sheet-consult-stop", {}, { record: id })
  expect(stop(USER)).toMatchObject(declined)
  consulted(t, id, consult("n1"), consult("n2", "seen"))
  expect(stop(t.ai).ok).toBe(false)
  expect(stop(USER).ok).toBe(true)
  expect(t.sheet(id).consults?.map(c => c.state)).toEqual(["stopped", "stopped"])
  consulted(t, id, { ...consult("n3", "talking"), replies: [{ text: "b", continueIn: "aiUi" }] })
  expect(stop(USER).ok).toBe(true)
  expect(t.sheet(id).consults?.map(c => c.state)).toEqual(["answered"])
  expect(t.answer(id, "q1", "a").ok).toBe(true)
})

test("答えを待つ相談のあるページのマークは、問うた AI が消せない（答えた後・ほかのページ・利用者は止めない）", () => {
  const t = world()
  const id = t.open().result?.sheet as string
  consulted(t, id, consult("n1", "seen"))
  // 止めなければ、マークが無いので断られる
  const remove = (actor: Actor, page = "q1") => t.act(actor, "mark-remove", { mark: "m1" }, { page })
  expect(remove(t.ai)).toMatchObject({ ok: false, reason: "denied", permission: CONSULT_MARK.id })
  expect(remove(t.ai, "q2")).toMatchObject(declined)
  expect(remove(USER)).toMatchObject(declined)
  expect(t.act(t.ai, "answer-sheet-consult-answer", { answers: [{ note: "n1", text: "a" }] }, { record: id }).ok).toBe(
    true,
  )
  expect(remove(t.ai)).toMatchObject(declined)
})

test("問うたワークルーム宛てのアノテーションをクエスチョンのページに送ると、答えているシートに相談を足す（答える前の送り直しは写しを替えて読んでいないに戻す）。ほかの宛先・AI が付けた物・閉じたシートには足さない", () => {
  const t = world()
  const id = t.open().result?.sheet as string
  const on = { page: "q1", folder: "q" }
  const follow = (workroom: string, sheet: AnswerSheet, by: Actor = USER, note = "n2") =>
    FOLLOW_CONSULT_ASK.follow(
      { by, workroom, annotation: { id: note, annotation: "@matomezu/base:note", props: { text: "y" } } as never, on },
      { records: { [ANSWER_SHEET.id]: { [sheet.id]: sheet } } } as never,
    ).records ?? []
  const record = (sheet: AnswerSheet) => [{ subject: ANSWER_SHEET.id, id, record: sheet }]
  const n2 = { ...consult("n2"), text: "y" }
  expect(follow(t.room, t.sheet(id))).toEqual(record({ ...t.sheet(id), consults: [n2] }))
  const one = { ...t.sheet(id), consults: [consult("n1")] }
  expect(follow(t.room, one)).toEqual(record({ ...t.sheet(id), consults: [consult("n1"), n2] }))
  const seen = { ...t.sheet(id), consults: [consult("n2", "seen")] }
  expect(follow(t.room, seen)).toEqual(record({ ...t.sheet(id), consults: [n2] }))
  const done = { ...t.sheet(id), consults: [consult("n2", "answered")] }
  expect(follow(t.room, done)).toEqual(record({ ...t.sheet(id), consults: [consult("n2", "answered"), n2] }))
  expect(follow("other", t.sheet(id))).toEqual([])
  expect(follow(t.room, t.sheet(id), t.ai)).toEqual([])
  expect(follow(t.room, { ...t.sheet(id), state: "cancelled" })).toEqual([])
  expect(FOLLOW_CONSULT_ASK.reads?.({ by: USER, workroom: t.room, annotation: {} as never, on }, CATALOG)).toEqual([
    { subject: ANSWER_SHEET.id, where: [{ key: "binder", eq: "q" }] },
  ])
})

test("相談が待たなくなると: 読まれたら「読んだ」に、利用者の手で読まれる前に消えたら（送り先を変えたら）外し、問うた AI が読まずに消したら「読んだ」に。読んだ後・覚えていない物・ほかの宛先・閉じたシートは変えない。問うた AI が読んだら答え方を知らせる", () => {
  const t = world()
  const id = t.open().result?.sheet as string
  const on = { page: "q1", folder: "q" }
  const note = (n: string, workroom = t.room) =>
    ({
      id: n,
      annotation: "@matomezu/base:note",
      anchors: ["x"],
      props: { workroom, text: "x", bubble: true, addedAt: "t", removeOnRead: false },
    }) as never
  // 相談 n1 が待たなくなったときの、シート sheet の変わり（after: 読んだなら同じ送り先の物、送り先を変えたならほかの宛先の物、消えたなら removed）
  const ended = (sheet: AnswerSheet, after: "read" | "removed" | "moved", by: Actor = USER, workroom = t.room) =>
    FOLLOW_CONSULT_SEEN.follow(
      {
        by,
        workroom,
        before: note("n1", workroom),
        after: after === "removed" ? "removed" : note("n1", after === "read" ? workroom : "other"),
        on,
      },
      { catalog: CATALOG, records: { [ANSWER_SHEET.id]: { [sheet.id]: sheet } } } as never,
    )
  const records = (...a: Parameters<typeof ended>) => ended(...a).records ?? []
  const with_ = (...consults: SheetConsult[]): AnswerSheet => ({ ...t.sheet(id), consults })
  const record = (sheet: AnswerSheet) => [{ subject: ANSWER_SHEET.id, id, record: sheet }]
  const two = with_(consult("n1"), consult("n2"))
  const cases: [string, AnswerSheet, "read" | "removed" | "moved", AnswerSheet[]][] = [
    ["読んだ", two, "read", [with_(consult("n1", "seen"), consult("n2"))]],
    ["1 つ消えた", two, "removed", [with_(consult("n2"))]],
    ["全部消えた", with_(consult("n1")), "removed", [t.sheet(id)]],
    ["送り先を変えた", with_(consult("n1")), "moved", [t.sheet(id)]],
    ["読んだ後に消えた", with_(consult("n1", "seen")), "removed", []],
    ["覚えていない物", with_(consult("n2")), "read", []],
    ["閉じたシート", { ...with_(consult("n1")), state: "cancelled" }, "read", []],
  ]
  for (const [name, sheet, after, out] of cases)
    expect([name, records(sheet, after)]).toEqual([name, out.flatMap(record)])
  expect(records(with_(consult("n1")), "read", USER, "other")).toEqual([])
  // 問うた AI が読まずに消した（送り先を変えた）なら、読んだのと同じ
  expect(records(two, "removed", t.ai)).toEqual(record(with_(consult("n1", "seen"), consult("n2"))))
  // 知らせるのは、問うた AI が読んで、読んでいない相談が残らないときだけ
  expect(ended(with_(consult("n1")), "read", USER).hostMessages).toBeUndefined()
  expect(ended(two, "read", t.ai).hostMessages).toBeUndefined()
  expect(ended(with_(consult("n1")), "read", t.ai).hostMessages).toEqual([
    { workroom: t.room, text: expect.stringContaining("answer-sheet-consult-answer") },
  ])
})
