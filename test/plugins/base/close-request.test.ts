// クローズリクエスト: AI が今の作業を閉じてよいか尋ね（郵便が届く）、利用者が閉じれば閉じた、閉じずに今の作業でなくなれば取り下げたになる。
// 答えを待つ郵便（awaitsUser）は、尋ねている間だけ
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ANSWER_SHEET } from "../../../web/src/plugins/base/answer-sheet"
import { CLOSE_REQUEST, CLOSE_WORK_CHECK, type CloseRequest } from "../../../web/src/plugins/base/close-request"
import { awaitingMailsFrom, awaitsUserReadsOf } from "../../../web/src/plugins/base/mail/awaits"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { MAIL } from "../../../web/src/plugins/base/mail/subject"
import type { Project } from "../../../web/src/plugins/taskboard/project"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket"
import { CORE_CATALOG } from "../../support"

const A = (id: string) => `@matomezu/taskboard:${id}`
type Done = { ok: boolean; reason?: string; detail?: string; result?: Record<string, unknown> }
type On = { record: string }
const ai = (workroom: string): Actor => ({ kind: "ai", workroom: { id: workroom } })

function board() {
  let w: World = { pages: {}, folders: {}, settings: {}, annotations: {}, records: {}, counters: {} }
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: On) => {
    const done = performIn(w, action.includes(":") ? action : A(action), args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now: "2026-12-01T00:00:00.000Z",
      today: "2026-12-01",
      actor,
    }) as PerformedIn
    if (done.ok)
      w = {
        ...w,
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
      }
    return done as unknown as Done
  }
  const user = (action: string, args: unknown, on?: On) => act(USER, action, args, on)
  const room = (name: string) =>
    (
      user("@matomezu/base:workroom-add", { name, bird: "@matomezu/base:bird-kind-inko" }) as Done & {
        result: { workroom: string }
      }
    ).result.workroom
  user("project-add", { name: "P", prefix: "T-" })
  const project = (Object.values(w.records[A("project")] ?? {})[0] as Project).id
  w.records = withRecords(w.records, [
    { subject: "@matomezu/workflow:workflow", id: project, record: { id: project, git: "none", off: [], prompts: [] } },
  ])
  const projectRecord = () => w.records[A("project")]?.[project] as Project
  const lane = (working: boolean) =>
    projectRecord().lanes.flatMap(l =>
      l.kind === "lane" && (l.id === projectRecord().workingLane) === working && l.id !== projectRecord().doneLane
        ? [l.id]
        : [],
    )[0] as string
  const add = (args: Record<string, unknown> = {}) =>
    (user("ticket-add", { project, name: "t", lane: "unsorted", ...args }) as Done & { result: { ticket: string } })
      .result.ticket
  const ask = (workroom: string) =>
    act(ai(workroom), "@matomezu/base:close-request-open", {
      title: "T-0001 済み",
      body: "main に入りました",
      checked: [],
      unchecked: [],
    })
  const request = (id: string) => w.records[CLOSE_REQUEST.id]?.[id] as CloseRequest
  const mails = () => Object.values(w.records[MAIL.id] ?? {}) as Mail[]
  const awaiting = (workroom: string) =>
    awaitingMailsFrom(
      CORE_CATALOG,
      readerOf(CORE_CATALOG, sourceOf(w.records), awaitsUserReadsOf(CORE_CATALOG)),
      // 参加者のいないワークルームの郵便には送り手が付かないので、ここで付ける
      mails().map(m => ({ ...m, sender: { participant: "p", workroom } })),
      workroom,
    )
  // 参加した AI に添える文（CLOSE_REQUEST の aiJoinedWorkroom）
  const joined = (workroom: string) =>
    CLOSE_REQUEST.aiJoinedWorkroom?.(
      workroom,
      readerOf(CORE_CATALOG, sourceOf(w.records), CLOSE_REQUEST.aiJoinedWorkroomReads ?? []),
    )
  return { act, user, room, add, ask, request, mails, awaiting, joined, doing: lane(true), todo: lane(false) }
}

test("今の作業を閉じてよいか尋ねると、尋ねているクローズリクエストとクローズリクエスト郵便ができ、郵便は答えを待つ。尋ねている間はもう尋ねられない", () => {
  const { room, add, ask, request, mails, awaiting, doing } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const done = ask(a)
  expect(done.ok).toBe(true)
  const id = (done.result as { request: string }).request
  expect(request(id)).toMatchObject({ workroom: a, work: { subject: A("ticket"), id: t1 }, state: "asking" })
  expect(mails()).toHaveLength(1)
  // 郵便の行き先は、閉じてよいかを尋ねた作業のレコード（チケット）
  expect(mails()[0]).toMatchObject({
    mail: "@matomezu/base:close-request-mail",
    from: "あ",
    to: { kind: A("ticket"), id: t1 },
  })
  expect(mails()[0]?.props).toEqual({
    request: id,
    title: "T-0001 済み",
    body: "main に入りました",
    checked: [],
    unchecked: [],
  })
  expect(awaiting(a)).toHaveLength(1)
  expect(ask(a)).toMatchObject({ ok: false })
})

test("手紙の行き先はレコードも指せる。スクリーンが見せると名乗らない種類のレコードは断る（在るかは確かめない）", () => {
  const { act, room, add, mails } = board()
  const a = room("あ")
  const t1 = add()
  const send = (to: unknown) => act(ai(a), "@matomezu/base:mail-send", { from: "あ", title: "見て", to })
  expect(send({ kind: A("ticket"), id: t1 }).ok).toBe(true)
  expect(mails()[0]?.to).toEqual({ kind: A("ticket"), id: t1 })
  expect(send({ kind: A("ticket"), id: "nope" }).ok).toBe(true)
  expect(send({ kind: A("ticket-history"), id: "h" })).toMatchObject({ ok: false })
  expect(send({ kind: A("ticket"), id: t1, book: "b" })).toMatchObject({ ok: false })
})

test("今の作業が無いワークルームは尋ねられない", () => {
  const { room, ask } = board()
  expect(ask(room("あ"))).toMatchObject({ ok: false })
})

test("利用者がチケットを完了にすると、尋ねていたクローズリクエストは閉じたになり、郵便は答えを待たない", () => {
  const { user, room, add, ask, request, awaiting, doing } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const id = (ask(a).result as { request: string }).request
  expect(user("ticket-complete", {}, { record: t1 }).ok).toBe(true)
  expect(request(id)).toMatchObject({ state: "closed", settledAt: "2026-12-01T00:00:00.000Z" })
  expect(awaiting(a)).toHaveLength(0)
})

test("閉じずに今の作業でなくなる（作業中でないレーンへ動かす）と、取り下げたになる", () => {
  const { user, room, add, ask, request, doing, todo } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const id = (ask(a).result as { request: string }).request
  user("ticket-update", { lane: todo }, { record: t1 })
  expect(request(id)?.state).toBe("withdrawn")
})

test("尋ねた AI は取り下げられ、ほかの AI は取り下げられない", () => {
  const { act, room, add, ask, request, doing } = board()
  const a = room("あ")
  const b = room("い")
  add({ lane: doing, assignees: [a] })
  const id = (ask(a).result as { request: string }).request
  expect(act(ai(b), "@matomezu/base:close-request-withdraw", {}, { record: id }).ok).toBe(false)
  expect(act(ai(a), "@matomezu/base:close-request-withdraw", {}, { record: id }).ok).toBe(true)
  expect(request(id)?.state).toBe("withdrawn")
})

test("尋ねている郵便を利用者が消すと、もう一度尋ねられ、郵便の消えたクローズリクエストは同じ書き込みで消える", () => {
  const { user, room, add, ask, request, mails, doing } = board()
  const a = room("あ")
  add({ lane: doing, assignees: [a] })
  const first = (ask(a).result as { request: string }).request
  expect(user("@matomezu/base:mail-remove", {}, { record: mails()[0]!.id }).ok).toBe(true)
  const again = ask(a)
  expect(again.ok).toBe(true)
  expect(request(first)).toBeUndefined()
  expect(request((again.result as { request: string }).request)?.state).toBe("asking")
})

test("答えを待つ郵便は、そのワークルームから送った物だけで、送り手の無い郵便は入らない", () => {
  const { room, add, ask, mails, doing } = board()
  const a = room("あ")
  add({ lane: doing, assignees: [a] })
  ask(a)
  const base = mails()[0]!
  const read = (m: Mail[]) =>
    awaitingMailsFrom(CORE_CATALOG, readerOf(CORE_CATALOG, sourceOf({}), awaitsUserReadsOf(CORE_CATALOG)), m, "w1")
  const sent = (workroom?: string): Mail => ({
    ...base,
    mail: "@matomezu/base:proposal",
    props: { title: "t", body: "", book: "b", changes: [{ action: "x", args: {} }], snapshot: {} },
    ...(workroom ? { sender: { participant: "p", workroom } } : {}),
  })
  expect(read([sent("w1")])).toHaveLength(1)
  expect(read([sent("w2"), sent()])).toHaveLength(0)
})

test("答えを待つか: 変更提案郵便は反映も失敗もしていない間、クエスチョン郵便はシートが答えている途中の間", () => {
  const awaits = (mail: string, props: unknown, records: Record<string, Record<string, unknown>> = {}) =>
    CORE_CATALOG.mails
      .get(mail)
      ?.awaitsUser?.(
        { id: "m", order: 1, mail, from: "あ", sentAt: "", senderKind: "ai", props } as Mail,
        readerOf(CORE_CATALOG, sourceOf(records), awaitsUserReadsOf(CORE_CATALOG)),
      )
  const proposal = { title: "t", body: "", book: "b", changes: [{ action: "x", args: {} }], snapshot: {} }
  expect(awaits("@matomezu/base:proposal", proposal)).toBe(true)
  expect(awaits("@matomezu/base:proposal", { ...proposal, appliedAt: "x" })).toBe(false)
  expect(awaits("@matomezu/base:proposal", { ...proposal, failedAt: "x" })).toBe(false)
  const sheet = (state: string) => ({
    [ANSWER_SHEET.id]: {
      s1: {
        id: "s1",
        book: "b",
        binder: "q",
        pageType: "@matomezu/question:question",
        workroom: "w1",
        state,
        answers: {},
        openedAt: "",
      },
    },
  })
  const question = { sheet: "s1", title: "問い" }
  expect(awaits("@matomezu/base:question-mail", question, sheet("answering"))).toBe(true)
  expect(awaits("@matomezu/base:question-mail", question, sheet("cancelled"))).toBe(false)
  expect(awaits("@matomezu/base:question-mail", question)).toBe(false)
})

test("closeWorkAction を名乗る種類は、その種類を宛先にする機能台帳のアクションを名乗り、workClosed も持つ。そうでなければ台帳アセンブルで E138", () => {
  const ticket = CORE_CATALOG.subjects.get(TICKET.id)!
  const codes = (extra: object) =>
    CLOSE_WORK_CHECK({
      ...CORE_CATALOG,
      subjects: new Map([...CORE_CATALOG.subjects, [TICKET.id, { ...ticket, ...extra }]]),
    } as never).map(p => p.code)
  expect(codes({})).toEqual([])
  expect(codes({ workClosed: undefined })).toEqual(["E138"])
  expect(codes({ closeWorkAction: "@matomezu/taskboard:nothing" })).toEqual(["E138"])
  expect(codes({ closeWorkAction: "@matomezu/base:mail-remove" })).toEqual(["E138"])
})

test("参加した AI に、そのワークルームが尋ねているクローズリクエストを添える。ほかのワークルームの物と、取り下げた物は添えない", () => {
  const { act, room, add, ask, joined, doing } = board()
  const a = room("あ")
  const b = room("い")
  add({ lane: doing, assignees: [a] })
  const id = (ask(a).result as { request: string }).request
  expect(joined(a)).toContain(id)
  expect(joined(b)).toBeUndefined()
  act(ai(a), "@matomezu/base:close-request-withdraw", {}, { record: id })
  expect(joined(a)).toBeUndefined()
})
