// カレントワーク: チケットのアクションが同じトランザクションで直す・ticket-start で取り替える・ticket-leave で抜ける。
// 見せる側の判定（currentTicketOf・作業の様子）は、古くなったカレントワークを外す

import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { performIn, type World } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import type { Records } from "../../../web/src/core/records"
import { NO_RECORD } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { workroomActivityOf, workroomWorkIn, workroomWorkOf } from "../../../web/src/plugins/base/participant/activity"
import { joinedBriefingIn } from "../../../web/src/plugins/base/participant/joined-briefing"
import { myWorkdeskIn } from "../../../web/src/plugins/base/participant/my-workdesk"
import { handoffDueIn } from "../../../web/src/plugins/base/participant/refresh-request"
import { workTitleIn } from "../../../web/src/plugins/base/participant/work-title"
import { workerBookOf, workerBookReadsOf } from "../../../web/src/plugins/base/participant/worker-book"
import { WORKROOM } from "../../../web/src/plugins/base/participant/workroom"
import { CURRENT_WORK, currentTicketOf } from "../../../web/src/plugins/taskboard/current-work"
import { nextWorkOf, workingTicketsOf } from "../../../web/src/plugins/taskboard/current-work/work"
import type { Project } from "../../../web/src/plugins/taskboard/project"
import { TICKET, type Ticket } from "../../../web/src/plugins/taskboard/ticket"
import { CORE_CATALOG, unmarked } from "../../support"
import { boardActions } from "./board-world"

const A = (id: string) => `@matomezu/taskboard:${id}`
type Done = { ok: boolean; reason?: string; detail?: string; result?: Record<string, unknown> }
type On = { record: string }
const ai = (workroom: string): Actor => ({ kind: "ai", workroom: { id: workroom } })

function board() {
  const { run, world } = boardActions("2026-11-21", "ja")
  const act = (actor: Actor, action: string, args: unknown, on?: On) => {
    const done = run(actor, action, args, on)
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
  const projectRecord = () => Object.values(world().records[A("project")] ?? {})[0] as Project
  const project = projectRecord().id
  const lane = (working: boolean) =>
    projectRecord().lanes.flatMap(l =>
      l.kind === "lane" && (l.id === projectRecord().workingLane) === working && l.id !== projectRecord().doneLane
        ? [l.id]
        : [],
    )[0] as string
  const doing = lane(true)
  const todo = lane(false)
  const add = (args: Record<string, unknown> = {}) =>
    (user("ticket-add", { project, name: "t", lane: "unsorted", ...args }) as Done & { result: { ticket: string } })
      .result.ticket
  // ワークルーム room のカレントワークが指すチケット（レコードが無ければ none）
  const work = (room: string) =>
    (world().records[CURRENT_WORK.id]?.[room] as { ticket: string } | undefined)?.ticket ?? "none"
  const ticketRecord = (id: string) => world().records[TICKET.id]?.[id] as Ticket
  return { act, user, room, project, projectRecord, doing, todo, add, work, ticketRecord, world }
}

test("カレントワークが none のワークルームは、作業中のレーンのチケットの担当に入ると、そのチケットがカレントワークになる。レーンから出ると none", () => {
  const { user, room, doing, todo, add, work } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  expect(work(a)).toBe(t1)
  user("ticket-update", { lane: todo }, { record: t1 })
  expect(work(a)).toBe("none")
  // 作業中のレーンへ戻すと、また入る
  user("ticket-update", { lane: doing }, { record: t1 })
  expect(work(a)).toBe(t1)
  // 担当から外すと none
  user("ticket-update", { assignees: [] }, { record: t1 })
  expect(work(a)).toBe("none")
})

test("カレントワークのあるワークルームを、ほかのチケットに当てても入れ替わらない（当てられているだけ）", () => {
  const { user, room, doing, add, work } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const t2 = add({ lane: doing })
  user("ticket-update", { assignees: [a] }, { record: t2 })
  expect(work(a)).toBe(t1)
})

test("ticket-update でレーンを指さずに担当を新しく付けると、作業中のレーンへ移り、カレントワークが none の担当のカレントチケットになる。カレントワークのある担当は入れ替わらない", () => {
  const { user, room, doing, todo, add, work, ticketRecord } = board()
  const a = room("あ")
  const b = room("い")
  const t1 = add({ lane: doing, assignees: [a] })
  expect(work(a)).toBe(t1)
  const t2 = add({ lane: todo })
  user("ticket-update", { assignees: [b, a] }, { record: t2 })
  expect(ticketRecord(t2).lane).toBe(doing)
  expect([work(a), work(b)]).toEqual([t1, t2])
  // レーンを指して付ければ移らない（予定として担当だけ付ける）
  const t3 = add({ lane: todo, assignees: [b] })
  expect(ticketRecord(t3).lane).toBe(todo)
  const t4 = add({ lane: todo })
  user("ticket-update", { lane: todo, assignees: [a] }, { record: t4 })
  expect(ticketRecord(t4).lane).toBe(todo)
  // 担当を外すだけ・並べ替えるだけでは移らない
  user("ticket-update", { assignees: [] }, { record: t4 })
  const t5 = add({ lane: todo })
  user("ticket-update", { lane: todo, assignees: [a, b] }, { record: t5 })
  user("ticket-update", { assignees: [b, a] }, { record: t5 })
  expect(ticketRecord(t5).lane).toBe(todo)
})

test("作業中のレーンが無いプロジェクトでは、担当を付けても移らない", () => {
  const { user, room, project, todo, add, work, ticketRecord } = board()
  const a = room("あ")
  user("project-update", { workingLane: "none" }, { record: project })
  const t1 = add({ assignees: [a] })
  expect(ticketRecord(t1).lane).toBe("unsorted")
  const t2 = add({ lane: todo })
  user("ticket-update", { assignees: [a] }, { record: t2 })
  expect(ticketRecord(t2).lane).toBe(todo)
  expect(work(a)).toBe("none")
})

test("ticket-start は取り替える: 作業中のレーンへ移し、担当に足し、前のチケットは当てられているだけに戻る", () => {
  const { act, room, doing, todo, add, work, ticketRecord } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const t2 = add({ lane: todo })
  const done = act(ai(a), "ticket-start", {}, { record: t2 })
  expect(done).toMatchObject({ ok: true, result: { workroom: a, previous: t1, lane: doing } })
  expect(work(a)).toBe(t2)
  expect(ticketRecord(t2)).toMatchObject({ lane: doing, assignees: [a] })
  expect(ticketRecord(t1).assignees).toEqual([a])
  // 同じチケットをもう一度始めても変わらない
  expect(act(ai(a), "ticket-start", {}, { record: t2 })).toMatchObject({ ok: true, result: { previous: t2 } })
})

test("ticket-start で作業中のレーンへ移ると、カレントワークが none のほかの担当にも入る", () => {
  const { act, room, todo, add, work } = board()
  const a = room("あ")
  const b = room("い")
  const t1 = add({ lane: todo, assignees: [b] })
  expect(work(b)).toBe("none")
  act(ai(a), "ticket-start", {}, { record: t1 })
  expect(work(a)).toBe(t1)
  expect(work(b)).toBe(t1)
})

test("ticket-start は担当に入った知らせを送らない（足すのは始めたワークルームだけ）", () => {
  const { act, user, room, todo, add } = board()
  const a = room("あ")
  const t1 = add({ lane: todo })
  const t2 = add({ lane: todo })
  expect((act(ai(a), "ticket-start", {}, { record: t1 }) as Done & { payloads?: unknown }).payloads).toBeUndefined()
  expect(
    (user("ticket-start", { workroom: a }, { record: t2 }) as Done & { payloads?: unknown }).payloads,
  ).toBeUndefined()
})

test("ticket-start: AI は workroom を渡せない。利用者は workroom を名前でも選べ、無ければ断る", () => {
  const { act, user, room, add, work } = board()
  const a = room("あ")
  const t1 = add()
  expect(act(ai(a), "ticket-start", { workroom: a }, { record: t1 }).ok).toBe(false)
  expect(user("ticket-start", {}, { record: t1 }).ok).toBe(false)
  expect(user("ticket-start", { workroom: "あ" }, { record: t1 }).ok).toBe(true)
  expect(work(a)).toBe(t1)
})

test("ticket-leave は抜ける: カレントワークを none に。unassign で担当からも外す。どちらでもなければ断る", () => {
  const { act, room, doing, add, work, ticketRecord } = board()
  const a = room("あ")
  const b = room("い")
  const t1 = add({ lane: doing, assignees: [a, b] })
  expect(act(ai(b), "ticket-leave", {}, { record: t1 })).toMatchObject({
    ok: true,
    result: { left: true, unassigned: false },
  })
  expect(work(b)).toBe("none")
  expect(ticketRecord(t1).assignees).toEqual([a, b])
  // 抜けたあと、ほかの変更で勝手に戻らない
  act(ai(a), "ticket-update", { name: "u" }, { record: t1 })
  expect(work(b)).toBe("none")
  expect(act(ai(b), "ticket-leave", { unassign: true }, { record: t1 })).toMatchObject({
    ok: true,
    result: { left: false, unassigned: true },
  })
  expect(ticketRecord(t1).assignees).toEqual([a])
  expect(work(a)).toBe(t1)
  expect(act(ai(b), "ticket-leave", {}, { record: t1 }).ok).toBe(false)
})

test("完了すると、そのチケットを指すカレントワークは全部 none（同じトランザクション）。作業中のチケットは消せない", () => {
  const { user, room, doing, add, work } = board()
  const a = room("あ")
  const b = room("い")
  const t1 = add({ lane: doing, assignees: [a, b] })
  expect([work(a), work(b)]).toEqual([t1, t1])
  user("ticket-complete", {}, { record: t1 })
  expect([work(a), work(b)]).toEqual(["none", "none"])
  const t2 = add({ lane: doing, assignees: [a] })
  expect(work(a)).toBe(t2)
  // ticket-remove が消せるのは完了の物だけ
  expect(user("ticket-remove", {}, { record: t2 }).ok).toBe(false)
  expect(work(a)).toBe(t2)
})

test("ワークルームを消すと、同じ書き込みでそのカレントワークを消し、ロック中のチケットも含めて担当から外す（消えた先の片付け）", () => {
  const { user, room, doing, add, world, ticketRecord } = board()
  const a = room("あ")
  const b = room("い")
  const t1 = add({ lane: doing, assignees: [a, b] })
  const t2 = add({ assignees: [b, a] })
  expect(user("ticket-lock", {}, { record: t2 }).ok).toBe(true)
  const done = user("@matomezu/base:workroom-remove", {}, { record: a })
  expect(done.ok).toBe(true)
  expect(world().records[CURRENT_WORK.id]?.[a]).toBeUndefined()
  expect(ticketRecord(t1).assignees).toEqual([b])
  expect(ticketRecord(t2).assignees).toEqual([b])
  expect(ticketRecord(t2).locked).toBe(true)
})

test("見せる側の判定: 作業中のレーンでなくなったレーンのチケットを指すカレントワークは、カレントチケットにも作業中にもならない", () => {
  const { user, room, project, doing, add, world } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const records = () => world().records as Record<string, Record<string, unknown>>
  const current = () =>
    currentTicketOf(
      a,
      (records()[CURRENT_WORK.id]?.[a] as { ticket: string } | undefined) ?? NO_RECORD,
      id => (records()[TICKET.id]?.[id] as Ticket | undefined) ?? NO_RECORD,
      id => (records()[A("project")]?.[id] as Project | undefined) ?? NO_RECORD,
    )
  expect((current() as { ticket: { id: string } }).ticket.id).toBe(t1)
  expect(workroomActivityOf(CORE_CATALOG, records(), a)).toBe("working")
  user("project-update", { workingLane: "none" }, { record: project })
  expect(current()).toBe(NO_RECORD)
  expect(workroomActivityOf(CORE_CATALOG, records(), a)).toBe("idle")
})

test("ticket-start は、完了のチケットと、作業中のレーンが無いプロジェクトのチケットでは断る", () => {
  const { act, user, room, project, add } = board()
  const a = room("あ")
  const done = add()
  user("ticket-complete", {}, { record: done })
  expect(act(ai(a), "ticket-start", {}, { record: done }).ok).toBe(false)
  user("project-update", { workingLane: "none" }, { record: project })
  expect(act(ai(a), "ticket-start", {}, { record: add() }).ok).toBe(false)
})

test("今カレントにしているチケットに ticket-start をしても、何も書かない", () => {
  const { act, room, doing, add } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const again = act(ai(a), "ticket-start", {}, { record: t1 }) as Done & { records?: readonly unknown[] }
  expect(again.ok).toBe(true)
  expect(again.records ?? []).toEqual([])
})

// 作業中のレーンのすぐ右に「テスト中」のレーンを足し、その id を返す
function addTestLane(b: ReturnType<typeof board>): string {
  const lanes = () => b.projectRecord().lanes
  const at = lanes().findIndex(l => l.kind === "lane" && l.id === b.doing) + 1
  const row = { kind: "lane", name: "テスト中", prompt: "", cardSize: "inherit" }
  expect(
    b.user(
      "project-update",
      { lanes: [...lanes().slice(0, at), row as never, ...lanes().slice(at)] },
      { record: b.project },
    ).ok,
  ).toBe(true)
  return (lanes()[at] as { id: string }).id
}

test("作業中のレーンより右へ進めても、カレントチケットのまま。ticket-start をしてもレーンは戻らず、左へ戻すと none", () => {
  const b = board()
  const testing = addTestLane(b)
  const a = b.room("あ")
  const t1 = b.add({ lane: b.doing, assignees: [a] })
  b.user("ticket-update", { lane: testing }, { record: t1 })
  expect(b.work(a)).toBe(t1)
  const again = b.act(ai(a), "ticket-start", {}, { record: t1 }) as Done & { records?: readonly unknown[] }
  expect([again.ok, again.records ?? [], b.ticketRecord(t1).lane]).toEqual([true, [], testing])
  b.user("ticket-update", { lane: b.todo }, { record: t1 })
  expect(b.work(a)).toBe("none")
  // 左から右のレーンへ直に入れても、カレントチケットにはならない。ticket-start で作業中のレーンへ移ってなる
  b.user("ticket-update", { lane: testing }, { record: t1 })
  expect(b.work(a)).toBe("none")
  b.act(ai(a), "ticket-start", {}, { record: t1 })
  expect([b.work(a), b.ticketRecord(t1).lane]).toEqual([t1, b.doing])
})

test("レーンの設定を変えて、カレントチケットが作業中から完了の手前までの外になると none。作業中のレーンを左へ替えたときは残る", () => {
  const start = () => {
    const b = board()
    const testing = addTestLane(b)
    const a = b.room("あ")
    const t1 = b.add({ lane: b.doing, assignees: [a] })
    b.user("ticket-update", { lane: testing }, { record: t1 })
    expect(b.work(a)).toBe(t1)
    const lanes = b.projectRecord().lanes
    const change = (args: unknown) => expect(b.user("project-update", args, { record: b.project }).ok).toBe(true)
    return { ...b, a, t1, testing, lanes, change }
  }
  // 並べ替えて、作業中のレーンより左にする
  const moved = start()
  const isTesting = (l: Project["lanes"][number]) => l.kind === "lane" && l.id === moved.testing
  moved.change({ lanes: [...moved.lanes.filter(isTesting), ...moved.lanes.filter(l => !isTesting(l))] })
  expect(moved.work(moved.a)).toBe("none")
  // 作業中のレーンを左のレーンに替える
  const left = start()
  left.change({ workingLane: left.todo })
  expect(left.work(left.a)).toBe(left.t1)
  // 完了のレーンを、間のレーンに替える
  const done = start()
  const at = done.lanes.findIndex(l => l.kind === "lane" && l.id === done.doing) + 1
  done.change({
    lanes: [
      ...done.lanes.slice(0, at),
      { kind: "lane", name: "間", prompt: "", cardSize: "inherit" } as never,
      ...done.lanes.slice(at),
    ],
  })
  expect(done.work(done.a)).toBe(done.t1)
  done.change({ doneLane: "間" })
  expect(done.work(done.a)).toBe("none")
})

test("ロックしたチケットでは ticket-start も ticket-leave も断る（チケットのアクションとして同じ扱い）", () => {
  const { act, user, room, doing, add, work } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  user("ticket-lock", {}, { record: t1 })
  expect(act(ai(a), "ticket-leave", {}, { record: t1 }).ok).toBe(false)
  expect(work(a)).toBe(t1)
  const t2 = add()
  user("ticket-lock", {}, { record: t2 })
  expect(act(ai(a), "ticket-start", {}, { record: t2 }).ok).toBe(false)
})

test("ロックの掛け外しには、カレントワークは応じない（古くなったカレントワークがそのチケットを指していても、ロックはチケットの locked だけを変える）", () => {
  const { room, todo, add, world } = board()
  const a = room("あ")
  const t1 = add({ lane: todo, assignees: [a] })
  // 作業中でないレーンのチケットを指す、古くなったカレントワーク
  const w = world()
  const stale: World = {
    ...w,
    records: { ...w.records, [CURRENT_WORK.id]: { ...(w.records[CURRENT_WORK.id] ?? {}), [a]: { id: a, ticket: t1 } } },
  }
  const done = performIn(
    stale,
    A("ticket-lock"),
    {},
    { record: t1 },
    {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => "z",
      now: "2026-11-21T00:00:00.000Z",
      today: "2026-11-21",
      actor: USER,
    },
  )
  expect(done.ok && done.records?.map(r => r.subject)).toEqual([TICKET.id])
})

test("作業中のレーンを無しにすると、そのレーンのチケットを指すカレントワークは none。戻すと、none のワークルームにまた入る（同じトランザクション）", () => {
  const { user, room, project, doing, add, work } = board()
  const a = room("あ")
  const b = room("い")
  const t1 = add({ lane: doing, assignees: [a] })
  expect(user("project-update", { workingLane: "none" }, { record: project }).ok).toBe(true)
  expect(work(a)).toBe("none")
  // 作業中のレーンの無い間に担当に入っても埋まらない
  user("ticket-update", { assignees: [a, b] }, { record: t1 })
  expect(work(b)).toBe("none")
  expect(user("project-update", { workingLane: doing }, { record: project }).ok).toBe(true)
  expect([work(a), work(b)]).toEqual([t1, t1])
  // 完了のレーンを選ぶ確かめも、作業中のレーンを一緒に変えるときに効く（チケットのいるレーンは断る）
  expect(user("project-update", { workingLane: "none", doneLane: doing }, { record: project }).ok).toBe(false)
})

// 機能台帳 catalog でワーカーブックを引くのに読む種類だけを、records から読む読み口
const reader = (catalog: CoreCatalog, records: Record<string, Record<string, unknown>>) =>
  readerOf(catalog, sourceOf(records as Records), workerBookReadsOf(catalog))

test("ワークルームの作業: カレントチケットがあれば作業中で、レコードはチケット。無ければ空き。ワーカーブックは、作業中ならチケットの物（名前はチケットの番号）、ほかはワークルームの物", () => {
  const { act, room, add, world } = board()
  const a = room("あ")
  const records = () => world().records as Record<string, Record<string, unknown>>
  expect(workroomWorkOf(CORE_CATALOG, records(), a)).toEqual({ kind: "idle" })
  expect(workerBookOf(CORE_CATALOG, reader(CORE_CATALOG, records()), a)).toEqual({
    workKey: { subject: WORKROOM.id, id: a },
    title: "あ",
  })
  const t1 = add({ name: "鳥と表示名" })
  act(ai(a), "ticket-start", {}, { record: t1 })
  expect(workroomWorkOf(CORE_CATALOG, records(), a)).toEqual({
    kind: "working",
    key: { subject: "@matomezu/taskboard:ticket", id: t1 },
    afterSwitch: "start",
  })
  expect(workerBookOf(CORE_CATALOG, reader(CORE_CATALOG, records()), a)).toEqual({
    workKey: { subject: "@matomezu/taskboard:ticket", id: t1 },
    title: "T-0001",
  })
  const none = { ...CORE_CATALOG, subjects: new Map() } as CoreCatalog
  expect(workerBookOf(none, reader(none, records()), a).workKey).toEqual({
    subject: WORKROOM.id,
    id: a,
  })
})

test("作業名: 作業中なら題名とワークルームの名前、空きなら空きの印（管理者は名前だけ）、答える種類が無ければ名前だけ、設定が止めていれば off", () => {
  const { act, user, room, add, world } = board()
  const a = room("ひよこ")
  const source = () => sourceOf(world().records as Records)
  const ja = { "@matomezu/base:lang": "matomezu:ja" }
  const title = (catalog: CoreCatalog, settings: Record<string, unknown>) =>
    workTitleIn(catalog, settings, source(), { id: a, name: "ひよこ" })
  expect(title(CORE_CATALOG, ja)).toEqual({ kind: "title", title: "ひよこ（空き）" })
  expect(title(CORE_CATALOG, {})).toEqual({ kind: "title", title: "ひよこ (idle)" })
  user("@matomezu/base:admin-set", { workroom: a })
  expect(title(CORE_CATALOG, ja)).toEqual({ kind: "title", title: "ひよこ" })
  user("@matomezu/base:admin-set", { workroom: "none" }, { record: "admin" })
  expect(title(CORE_CATALOG, ja)).toEqual({ kind: "title", title: "ひよこ（空き）" })
  act(ai(a), "ticket-start", {}, { record: add({ name: "鳥と表示名" }) })
  expect(title(CORE_CATALOG, ja)).toEqual({
    kind: "title",
    title: "T-0001 鳥と表示名 ひよこ",
    sessionTitle: "ひよこ T-0001 鳥と表示名",
  })
  const noAnswer = { ...CORE_CATALOG, subjects: new Map() } as CoreCatalog
  expect(title(noAnswer, ja)).toEqual({ kind: "title", title: "ひよこ" })
  expect(title(CORE_CATALOG, { ...ja, "@matomezu/base:session-rename": false })).toEqual({ kind: "off" })
  const off = { ...ja, "@matomezu/base:session-rename": false }
  user("@matomezu/base:workroom-update", { sessionRename: true }, { record: a })
  expect(title(CORE_CATALOG, off)).toEqual({ kind: "title", title: "", sessionTitle: "ひよこ T-0001 鳥と表示名" })
  user("@matomezu/base:workroom-update", { sessionRename: false }, { record: a })
  expect(title(CORE_CATALOG, ja)).toEqual({ kind: "title", title: "T-0001 鳥と表示名 ひよこ", sessionTitle: "" })
  user("@matomezu/base:workroom-update", { sessionRename: null }, { record: a })
  expect(title(CORE_CATALOG, off)).toEqual({ kind: "off" })
})

test("今の作業が替わると、同じ書き込みでワークルームのレコードに今の作業と離れた作業を写し、その AI に 1 通だけ知らせる（誰が替えても）", () => {
  const { act, user, room, doing, add, world } = board()
  const a = room("ひよこ")
  const roomRecord = () => world().records[WORKROOM.id]?.[a] as { work?: unknown; handoffTarget?: unknown }
  const texts = (d: Done) =>
    ((d as Done & { hostMessages?: { workroom: string; text: string }[] }).hostMessages ?? [])
      .filter(m => m.workroom === a)
      .map(m => unmarked(m.text))
  // 利用者が振った: 空きから作業へ。離れた作業は無いので、会話を空にする頼み方は添えない
  const t1 = add({ name: "一", lane: doing, assignees: [a] })
  expect(roomRecord().work).toEqual({ subject: TICKET.id, id: t1 })
  expect(roomRecord().handoffTarget).toBeUndefined()
  // 替わらない書き込みでは知らせない
  expect(texts(user("ticket-update", { name: "一の二" }, { record: t1 }))).toEqual([])
  // AI 自身が替えた: 知らせは行った AI にも届き（常駐が答えの notice で渡す）、離れた作業を覚える
  const t2 = add({ name: "二", lane: doing, assignees: [a] })
  const [changed] = texts(act(ai(a), "ticket-start", {}, { record: t2 }))
  expect(changed).toContain("Your current work changed from T-0001")
  expect(changed).toContain(`read_records with kind "${TICKET.id}" and id "${t2}"`)
  expect(changed).toContain("@matomezu/base:refresh-request")
  expect(roomRecord()).toMatchObject({ work: { id: t2 }, handoffTarget: { id: t1 } })
  // 担当で作業中の物が残っていれば、それが次の作業になる
  expect(texts(user("ticket-complete", {}, { record: t2 }))[0]).toContain("changed from T-0002")
  // 終わって空きになった: 今の作業は消え、離れた作業は終わった物
  const [ended] = texts(user("ticket-complete", {}, { record: t1 }))
  expect(ended).toContain("no current work")
  expect(ended).toContain('read_folder with folder "my-workdesk"')
  expect(roomRecord().work).toBeUndefined()
  expect(roomRecord().handoffTarget).toEqual({ subject: TICKET.id, id: t1 })
  // 離れた作業を後から消すと、同じ書き込みで引継ぎ対象チケットからも外れる
  user("ticket-remove", {}, { record: t1 })
  expect(roomRecord().handoffTarget).toBeUndefined()
})

test("今の作業が替わると、管理者のワークルームにも、替わったワークルームの全部を 1 通にまとめて知らせる。管理者のワークルームの替わりは載せない。完了の知らせはこれだけ", () => {
  const { act, user, room, doing, add } = board()
  const admin = room("管理")
  const a = room("あ")
  const b = room("い")
  user("@matomezu/base:admin-set", { workroom: admin })
  const toAdmin = (d: Done) =>
    ((d as Done & { hostMessages?: { workroom: string; text: string }[] }).hostMessages ?? [])
      .filter(m => m.workroom === admin && m.text.startsWith("The current work of workrooms"))
      .map(m => m.text)
  const t1 = add({ name: "一", lane: doing, assignees: [a, b] })
  // 2 つのワークルームが同じ書き込みで替わる: 1 通。閉じたときの知らせはこれだけ
  const done = act(ai(b), "ticket-complete", {}, { record: t1 }) as Done & { payloads?: unknown }
  expect(done.payloads).toBeUndefined()
  expect(toAdmin(done)).toEqual([
    "The current work of workrooms changed: あ: it has no current work now (it was T-0001 一). T-0001 一 is completed (it is in the done lane). い: it has no current work now (it was T-0001 一). T-0001 一 is completed (it is in the done lane).",
  ])
  const t2 = add({ name: "二", lane: doing, assignees: [a] })
  const t3 = add({ name: "三" })
  expect(toAdmin(act(ai(a), "ticket-start", {}, { record: t3 }))).toEqual([
    "The current work of workrooms changed: あ: its current work changed from T-0002 二 to T-0003 三. T-0002 二 is not completed: it is still assigned to あ in the working lane.",
  ])
  // 管理者のワークルームだけが替わったときは送らない
  expect(toAdmin(act(ai(admin), "ticket-start", {}, { record: t2 }))).toEqual([])
  // 管理者がいなければ送らない
  user("@matomezu/base:admin-set", { workroom: "none" }, { record: "admin" })
  const none = user("ticket-complete", {}, { record: t3 }) as Done & {
    hostMessages?: { workroom: string; plugin: string }[]
  }
  expect(none.hostMessages?.map(m => m.workroom)).toEqual([a])
  // 常駐メッセージには、返したフォローステップのプラグインを土台が付ける（AI に届く行の出どころ）
  expect(none.hostMessages?.map(m => m.plugin)).toEqual(["@matomezu/base"])
})

test("作業が替わった知らせは、前のチケットの今を言う: 完了した・担当から外れた・作業中のレーンに無い・まだカレントチケットになれる", () => {
  const { act, user, room, project, doing, todo, add, world } = board()
  const admin = room("管理")
  const a = room("あ")
  user("@matomezu/base:admin-set", { workroom: admin })
  const sent = (d: Done) => (d as Done & { hostMessages?: { workroom: string; text: string }[] }).hostMessages ?? []
  const toAdmin = (d: Done) => sent(d).find(m => m.workroom === admin)?.text ?? ""
  const toA = (d: Done) => sent(d).find(m => m.workroom === a)?.text ?? ""
  // 作業中のレーンに残したまま抜けた（AI 自身への文は your workroom と呼ぶ）
  const t1 = add({ name: "一", lane: doing, assignees: [a] })
  const left = act(ai(a), "ticket-leave", {}, { record: t1 })
  expect(toAdmin(left)).toContain(
    "あ: it has no current work now (it was T-0001 一). T-0001 一 is not completed: it is still assigned to あ in the working lane.",
  )
  expect(toA(left)).toContain(
    "Your workroom has no current work now (it was T-0001 一). T-0001 一 is not completed: it is still assigned to your workroom in the working lane.",
  )
  // 担当から外れた
  act(ai(a), "ticket-start", {}, { record: t1 })
  expect(toAdmin(user("ticket-update", { assignees: [] }, { record: t1 }))).toContain(
    "T-0001 一 is not completed: あ is no longer its assignee.",
  )
  // 作業中のレーンから出た（レーンは名前と id で言う）
  const t2 = add({ name: "二", lane: doing, assignees: [a] })
  const p = world().records[A("project")]?.[project] as Project | undefined
  const todoName = p?.lanes.flatMap(l => (l.kind === "lane" && l.id === todo ? [l.name] : []))[0]
  expect(toAdmin(user("ticket-update", { lane: todo }, { record: t2 }))).toContain(
    `T-0002 二 is not completed: it is in lane "${todoName}" (${todo}), which is not the working lane.`,
  )
})

test("会話を空にする頼み: 引継ぎ対象チケットがあれば refresh-request を頼む文とそのチケット。無い・そのチケットを消したなら無し", () => {
  const { act, user, room, doing, add, world } = board()
  const a = room("ひよこ")
  const due = () => handoffDueIn(CORE_CATALOG, sourceOf(world().records as Records), a)
  const t1 = add({ name: "一", lane: doing, assignees: [a] })
  expect(due()).toBeUndefined()
  act(ai(a), "ticket-start", {}, { record: add({ name: "二" }) })
  expect(due()?.text).toContain("You left T-0001 一")
  expect(due()?.text).toContain("@matomezu/base:refresh-request")
  expect(due()?.target).toEqual({ subject: TICKET.id, id: t1 })
  // 消せるのは完了の物だけ
  user("ticket-complete", {}, { record: t1 })
  expect(due()?.target).toEqual({ subject: TICKET.id, id: t1 })
  user("ticket-remove", {}, { record: t1 })
  expect(due()).toBeUndefined()
})

test("ワークルームの作業は、答える種類のうち機能台帳の並びで最初に作業中と答えた物。どれも作業中でなければ空き", () => {
  const answer = (work: { kind: "working"; title: string } | { kind: "idle" }) => ({
    workroomWork: () =>
      work.kind === "working" ? { kind: "working", key: { subject: "s", id: work.title }, afterSwitch: "start" } : work,
  })
  const catalog = (...subjects: object[]) =>
    ({ ...CORE_CATALOG, subjects: new Map(subjects.map((s, i) => [`s${i}`, s])) }) as unknown as CoreCatalog
  const source = readerOf(CORE_CATALOG, sourceOf({} as Records), [])
  expect(
    workroomWorkIn(
      catalog(
        answer({ kind: "idle" }),
        answer({ kind: "working", title: "先" }),
        answer({ kind: "working", title: "後" }),
      ),
      source,
      "w",
    ),
  ).toEqual({ kind: "working", key: { subject: "s", id: "先" }, afterSwitch: "start" })
  expect(workroomWorkIn(catalog(answer({ kind: "idle" }), {}), source, "w")).toEqual({ kind: "idle" })
  expect(workroomWorkIn(catalog({}), source, "w")).toBe("unknown")
})

test("ワークルームの作業を答える種類は、workroomWorkReads に書いた種類だけを読める（ほかは none と空）", () => {
  const seen: unknown[] = []
  const catalog = {
    ...CORE_CATALOG,
    subjects: new Map([
      [
        "s",
        {
          workroomWorkReads: ["a"],
          workroomWork: (
            w: string,
            read: { record(s: string, id: string): unknown; find(s: string, where: []): readonly unknown[] },
          ) => {
            seen.push(read.record("a", w), read.record("b", w), read.find("b", []))
            return { kind: "idle" }
          },
        },
      ],
    ]),
  } as unknown as CoreCatalog
  const records = { a: { w: { id: "w" } }, b: { w: { id: "w" } } } as unknown as Records
  workroomWorkIn(catalog, readerOf(catalog, sourceOf(records), ["a", "b"]), "w")
  expect(seen).toEqual([{ id: "w" }, "none", []])
})

test("次に選ぶ物: 担当で作業中のレーンにあるチケット（除く物のほか）。更新の新しい順、次に番号。1 枚ならそれ、0 枚か 2 枚以上なら none", () => {
  const p = {
    id: "p",
    workingLane: "doing",
    lanes: [
      { kind: "lane", id: "doing" },
      { kind: "lane", id: "todo" }, // 作業中のレーンの右
    ],
  } as never
  const projectOf = (id: string): typeof p | typeof NO_RECORD => (id === "p" ? p : NO_RECORD)
  const t = (id: string, number: number, lane: string, assignees: string[], updatedAt = "2026-11-21") => ({
    id,
    number,
    lane,
    assignees,
    project: "p",
    updatedAt,
  })
  const tickets = [
    t("t1", 1, "doing", ["a"]),
    t("t2", 2, "doing", ["b", "a"], "2026-11-22"),
    t("t3", 3, "todo", ["a"]), // 作業中のレーンでない
    t("t4", 4, "doing", ["b"]), // 担当でない
    { ...t("t5", 5, "doing", ["a"]), project: "gone" }, // プロジェクトが無い
    t("t6", 6, "doing", ["a"]),
  ]
  expect(workingTicketsOf("a", tickets, projectOf).map(x => x.id)).toEqual(["t2", "t1", "t6"])
  expect(nextWorkOf("a", tickets, projectOf)).toBe("none")
  expect(nextWorkOf("a", tickets, projectOf, ["t2", "t6"])).toBe("t1")
  expect(nextWorkOf("a", tickets, projectOf, ["t1", "t2", "t6"])).toBe("none")
  // 消したワークルームの id が担当に残っていても、ほかのワークルームの選びに入らない
  expect(nextWorkOf("gone-room", tickets, projectOf)).toBe("none")
})

test("カレントチケットが終わると、担当で作業中のレーンに残る物が 1 枚ならそれがカレントに、2 枚以上なら none（完了）", () => {
  const { user, act, room, doing, add, work } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const t2 = add({ lane: doing, assignees: [a] })
  expect(work(a)).toBe(t1)
  user("ticket-complete", {}, { record: t1 })
  expect(work(a)).toBe(t2)
  const t3 = add({ lane: doing, assignees: [a] })
  const t4 = add({ lane: doing, assignees: [a] })
  act(ai(a), "ticket-start", {}, { record: t3 })
  user("ticket-complete", {}, { record: t3 })
  expect(work(a)).toBe("none")
  // 選ばれなかった物は担当のまま。ticket-start で始められる
  expect(act(ai(a), "ticket-start", {}, { record: t4 }).ok).toBe(true)
  expect(work(a)).toBe(t4)
})

test("カレントチケットの担当から外れる・作業中のレーンを出ると、残る 1 枚がカレントになる", () => {
  const { user, room, doing, todo, add, work } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const t2 = add({ lane: doing, assignees: [a] })
  user("ticket-update", { assignees: [] }, { record: t1 })
  expect(work(a)).toBe(t2)
  user("ticket-update", { assignees: [a] }, { record: t1 })
  user("ticket-update", { lane: todo }, { record: t2 })
  expect(work(a)).toBe(t1)
})

test("ticket-leave は、抜けた物を除いて残る 1 枚をカレントにし、結果で返す。2 枚以上なら none と、その並び（waiting）", () => {
  const { act, room, doing, add, work } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  const t2 = add({ lane: doing, assignees: [a] })
  expect(act(ai(a), "ticket-leave", {}, { record: t1 })).toMatchObject({
    ok: true,
    result: { left: true, current: t2 },
  })
  expect(work(a)).toBe(t2)
  const t3 = add({ lane: doing, assignees: [a] })
  const left = act(ai(a), "ticket-leave", {}, { record: t2 })
  expect(left).toMatchObject({ ok: true, result: { left: true, current: "none", waiting: [t1, t3] } })
  expect(work(a)).toBe("none")
})

test("作業中のレーンを右のレーンへ替えると、前のレーンのチケットはカレントチケットでなくなり、新しいレーンの担当のチケットがカレントチケットになる", () => {
  const b0 = board()
  const testing = addTestLane(b0)
  const { user, room, project, doing, add, work, world } = b0
  const a = room("あ")
  const b = room("い")
  const t1 = add({ lane: doing, assignees: [a] })
  const t2 = add({ lane: testing, assignees: [a] })
  const t3 = add({ lane: testing, assignees: [b] })
  expect([work(a), work(b)]).toEqual([t1, "none"])
  const lanes = () => (world().records[A("project")]?.[project] as Project | undefined)?.lanes
  const before = lanes()
  expect(user("project-update", { workingLane: testing }, { record: project }).ok).toBe(true)
  expect(lanes()).toEqual(before) // レーンの並びは変わらず、作業中のレーンだけが替わる
  expect([work(a), work(b)]).toEqual([t2, t3])
})

test("lanes だけを渡したとき、作業中のレーンは、残っていればそのまま、消えていれば無し。ほかに id か名前で選べ、無いレーンは断る", () => {
  const { user, project, doing, todo, world } = board()
  const now = () => world().records[A("project")]?.[project] as Project
  const lanes = now().lanes
  expect(user("project-update", { lanes: [...lanes].reverse() }, { record: project }).ok).toBe(true)
  expect(now().workingLane).toBe(doing)
  const without = lanes.filter(l => l.kind !== "lane" || l.id !== doing)
  expect(user("project-update", { lanes: without }, { record: project }).ok).toBe(true)
  expect("workingLane" in now()).toBe(false)
  const name = without.flatMap(l => (l.kind === "lane" && l.id === todo ? [l.name] : []))[0]
  expect(user("project-update", { workingLane: name }, { record: project }).ok).toBe(true)
  expect(now().workingLane).toBe(todo)
  expect(user("project-update", { workingLane: "gone" }, { record: project }).ok).toBe(false)
})

test("空きのワークルームに担当で作業中の物が残っていれば、AI の作業机の文（参加の文・read_folder）がそれを並べる。作業中のワークルームには並べない", () => {
  const { act, room, doing, add, world } = board()
  const a = room("あ")
  const b = room("い")
  const records = () => world().records as Records
  const t1 = add({ lane: doing, assignees: [a] })
  add({ lane: doing, assignees: [a] })
  add({ lane: doing, assignees: [a] })
  add({ lane: doing, assignees: [b] })
  act(ai(a), "ticket-leave", { unassign: true }, { record: t1 })
  const desk = (r: string) => myWorkdeskIn(CORE_CATALOG, sourceOf(records()), {}, r).forAi
  expect(workroomWorkOf(CORE_CATALOG, records(), a)).toEqual({ kind: "idle" })
  expect(desk(a)).toContain("Ask the user which one")
  expect(workroomWorkOf(CORE_CATALOG, records(), b)).toMatchObject({ kind: "working" })
  expect(desk(b)).not.toContain("Ask the user which one")
})

test("ワークルームの作業を答えるとき、空きのワークルームでも担当のチケットを探さない（AI に添える文は aiWorkroomIdle が作る）", () => {
  const { act, room, doing, add, world } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  add({ lane: doing, assignees: [a] })
  add({ lane: doing, assignees: [a] })
  act(ai(a), "ticket-leave", { unassign: true }, { record: t1 })
  const read = readerOf(CORE_CATALOG, sourceOf(world().records as Records), workerBookReadsOf(CORE_CATALOG))
  const found: string[] = []
  const counted = {
    ...read,
    find: (subject: string, where: Parameters<typeof read.find>[1]) => {
      found.push(subject)
      return read.find(subject, where)
    },
  }
  expect(workroomWorkIn(CORE_CATALOG, counted, a)).toEqual({ kind: "idle" })
  expect(found).not.toContain(TICKET.id)
})

test("makeCurrent: 管理者の AI と利用者は、担当に新しく入れたワークルームの今の作業をこのチケットに替えられる（前のチケットは担当のまま）。ほかの AI は断る", () => {
  const { act, user, room, project, doing, todo, add, work, ticketRecord } = board()
  const admin = room("管理")
  const a = room("あ")
  const b = room("い")
  user("@matomezu/base:admin-set", { workroom: admin })
  const t1 = add({ lane: doing, assignees: [a] })
  const t2 = add({ lane: todo })
  // 管理者でない AI は断る（担当にも入らない）
  expect(act(ai(b), "ticket-update", { assignees: [a], makeCurrent: true }, { record: t2 }).ok).toBe(false)
  expect(ticketRecord(t2).assignees).toEqual([])
  // 管理者の AI は替えられる: 作業中のレーンへ移り、前のチケットは担当のまま
  const done = act(ai(admin), "ticket-update", { assignees: [a], makeCurrent: true }, { record: t2 }) as Done & {
    payloads?: unknown
  }
  expect(done.ok).toBe(true)
  expect(work(a)).toBe(t2)
  expect(ticketRecord(t2).lane).toBe(doing)
  expect(ticketRecord(t1).assignees).toEqual([a])
  // 作業が替わった知らせが言うので、担当に入った知らせは送らない
  expect(done.payloads).toBeUndefined()
  // 利用者も替えられる（ticket-add でも）
  // ticket-add の makeCurrent は作業中のレーンを指さないと断る
  expect(user("ticket-add", { project, name: "u", lane: "unsorted", assignees: [a], makeCurrent: true }).ok).toBe(false)
  const t3 = add({ lane: doing, assignees: [a], makeCurrent: true })
  expect(work(a)).toBe(t3)
})

test("makeCurrent: 新しく担当に入るワークルームが無い・作業中でないレーンを指した・完了したときは断る（レーンの決まりは ticket-start と同じ laneToWorkOn）", () => {
  const { user, room, doing, todo, add, work } = board()
  const a = room("あ")
  const t1 = add({ lane: doing, assignees: [a] })
  expect(user("ticket-update", { assignees: [a], makeCurrent: true }, { record: t1 }).ok).toBe(false)
  const t2 = add({ lane: todo })
  expect(user("ticket-update", { lane: todo, assignees: [a], makeCurrent: true }, { record: t2 }).ok).toBe(false)
  user("ticket-complete", {}, { record: t2 })
  expect(user("ticket-update", { assignees: [a], makeCurrent: true }, { record: t2 }).ok).toBe(false)
  expect(work(a)).toBe(t1)
})

test("待機指定の無い作業は始め、有る作業は待つ: 前の作業があれば、引継ぎ対象チケットと同じ間だけワークルームに afterSwitch を写す。無ければ写さず、知らせで言う。次の切り替えで入れ替わる", () => {
  const { act, user, room, doing, add, world } = board()
  const a = room("あ")
  const b = room("い")
  const roomRecord = (id: string) =>
    world().records[WORKROOM.id]?.[id] as { afterSwitch?: unknown; handoffTarget?: unknown }
  const texts = (d: Done, id: string) =>
    ((d as Done & { hostMessages?: { workroom: string; text: string }[] }).hostMessages ?? [])
      .filter(m => m.workroom === id)
      .map(m => m.text)
  // 前の作業が無い: 写さず、知らせが言う
  const t0 = add({ lane: doing })
  const [now] = texts(user("ticket-update", { assignees: [b], waitingAssignees: [b] }, { record: t0 }), b)
  expect(now).toContain("wait for the user's instructions")
  expect(roomRecord(b).afterSwitch).toBeUndefined()
  // 前の作業がある: 引継ぎ対象チケットと一緒に写す。待機指定が無ければ start
  const t1 = add({ lane: doing, assignees: [a] })
  const t2 = add({ lane: doing })
  const [changed] = texts(user("ticket-update", { assignees: [a], makeCurrent: true }, { record: t2 }), a)
  expect(changed).toContain("start your current work now")
  expect(changed).toContain("give them again")
  expect(roomRecord(a)).toMatchObject({ handoffTarget: { id: t1 }, afterSwitch: "start" })
  // 待機指定のあるチケットへ替えたら wait
  const t3 = add({ lane: doing })
  const [waiting] = texts(
    user("ticket-update", { assignees: [a], makeCurrent: true, waitingAssignees: [a] }, { record: t3 }),
    a,
  )
  expect(waiting).not.toContain("start your current work now")
  expect(roomRecord(a)).toMatchObject({ handoffTarget: { id: t2 }, afterSwitch: "wait" })
  // 自分で ticket-start で替えたら、待機指定の無い t1 なので start
  act(ai(a), "ticket-start", {}, { record: t1 })
  expect(roomRecord(a)).toMatchObject({ handoffTarget: { id: t3 }, afterSwitch: "start" })
})

test("待機指定は、どの道でカレントワークになっても読み、使ったら消す（ほかのチケットの印は残す）", () => {
  const { act, user, room, doing, todo, add, world, work } = board()
  const a = room("あ")
  const current = (id: string) =>
    world().records[CURRENT_WORK.id]?.[id] as {
      id: string
      ticket: string
      afterSwitch?: string
      waitTickets?: string[]
    }
  // 担当に入って空きが埋まる（ticket-add）
  const t1 = add({ lane: doing, assignees: [a], waitingAssignees: [a] })
  expect(current(a)).toEqual({ id: a, ticket: t1, afterSwitch: "wait" })
  // 作業中でないレーンに 2 枚、印を付けておく
  const t2 = add({ lane: todo, assignees: [a], waitingAssignees: [a] })
  const t3 = add({ lane: todo, assignees: [a] })
  expect(current(a).waitTickets).toEqual([t2])
  // 前の作業が閉じて、残り 1 枚が今の作業になる
  user("ticket-update", { lane: doing }, { record: t3 })
  user("ticket-complete", {}, { record: t1 })
  expect(work(a)).toBe(t3)
  expect(current(a)).toMatchObject({ afterSwitch: "start", waitTickets: [t2] })
  // ticket-start で印のあるチケットへ
  act(ai(a), "ticket-start", {}, { record: t2 })
  expect(current(a)).toEqual({ id: a, ticket: t2, afterSwitch: "wait" })
})

test("待機指定: 担当でない・今の作業が既にそのチケット・管理者でない AI がほかのワークルームに付けるのは断る。担当から外れたら消える", () => {
  const { act, user, room, doing, todo, add, world } = board()
  const a = room("あ")
  const b = room("い")
  const current = (id: string) => world().records[CURRENT_WORK.id]?.[id] as { waitTickets?: string[] } | undefined
  const t1 = add({ lane: doing, assignees: [a] })
  expect(user("ticket-update", { waitingAssignees: [b] }, { record: t1 }).ok).toBe(false)
  expect(user("ticket-update", { waitingAssignees: [a] }, { record: t1 }).ok).toBe(false)
  const t2 = add({ lane: todo, assignees: [a, b] })
  expect(act(ai(a), "ticket-update", { waitingAssignees: [b] }, { record: t2 }).ok).toBe(false)
  // 自分のワークルームには付けられる。チケットは変わらない
  const before = world().records[TICKET.id]?.[t2]
  expect(act(ai(a), "ticket-update", { waitingAssignees: [a] }, { record: t2 }).ok).toBe(true)
  expect(world().records[TICKET.id]?.[t2]).toEqual(before)
  expect(current(a)?.waitTickets).toEqual([t2])
  // 全部の並びなので、空にすると外れる
  user("ticket-update", { waitingAssignees: [a, b] }, { record: t2 })
  user("ticket-update", { waitingAssignees: [b] }, { record: t2 })
  expect(current(a)?.waitTickets).toBeUndefined()
  expect(current(b)?.waitTickets).toEqual([t2])
  // 担当から外れたら消える
  user("ticket-update", { assignees: [a] }, { record: t2 })
  expect(current(b)?.waitTickets).toBeUndefined()
})

test("ticket-switch は本人・管理者・利用者だけ。両方の担当とレーン、再指定時の待機を保つ", () => {
  const { act, user, room, doing, add, work, ticketRecord, world } = board()
  const a = room("担当"),
    b = room("管理者"),
    c = room("ほか")
  user("@matomezu/base:admin-set", { workroom: b })
  const first = add({ lane: doing, assignees: [a] })
  const next = add({ lane: doing, assignees: [a, c], waitingAssignees: [a] })
  const before = [ticketRecord(first), ticketRecord(next)]
  expect(act(ai(c), "ticket-switch", { workroom: a }, { record: next }).ok).toBe(false)
  expect(work(a)).toBe(first)
  expect(act(ai(a), "ticket-switch", {}, { record: next })).toMatchObject({
    ok: true,
    result: { previous: first, workroom: a, lane: doing },
  })
  expect(act(ai(a), "ticket-switch", {}, { record: next }).ok).toBe(true)
  expect(world().records[CURRENT_WORK.id]?.[a]).toMatchObject({ ticket: next, afterSwitch: "wait" })
  expect(act(ai(b), "ticket-switch", { workroom: "担当" }, { record: first }).ok).toBe(true)
  expect(work(a)).toBe(first)
  expect(user("ticket-switch", { workroom: a }, { record: next }).ok).toBe(true)
  expect(work(a)).toBe(next)
  expect(work(c)).toBe(next)
  expect([ticketRecord(first), ticketRecord(next)]).toEqual(before)
})

test("ticket-switch は担当外・未分類・完了を断り、複数候補なら自動で選ばない", () => {
  const { act, user, room, doing, add, work } = board()
  const a = room("担当")
  const first = add({ lane: doing, assignees: [a] })
  const second = add({ lane: doing, assignees: [a] })
  const third = add({ lane: doing, assignees: [a] })
  const change = (record: string) => act(ai(a), "ticket-switch", {}, { record })
  expect(change(add({ lane: doing })).ok).toBe(false)
  expect(user("ticket-update", { lane: "unsorted" }, { record: third }).ok).toBe(true)
  expect(change(third).ok).toBe(false)
  user("ticket-update", { lane: doing }, { record: third })
  expect(work(a)).toBe(first)
  expect(user("ticket-complete", {}, { record: first }).ok).toBe(true)
  expect(work(a)).toBe("none")
  expect(change(first).ok).toBe(false)
  expect(change(second).ok).toBe(true)
  expect(work(a)).toBe(second)
})

test("参加と作業の切り替えの文に、次の担当チケットの質問を出す前の操作を含める", () => {
  const { room, doing, add, world } = board()
  const a = room("担当")
  const brief = (part: "all" | "work") =>
    joinedBriefingIn(
      CORE_CATALOG,
      {
        source: sourceOf(world().records),
        folders: {},
        bookOf: () => undefined,
        setting: () => undefined,
        now: new Date(0),
      },
      a,
      false,
      undefined,
      part,
    )
  expect(brief("work")).not.toContain("ticket-switch")
  add({ lane: doing, assignees: [a] })
  expect(brief("all")).toContain("@matomezu/taskboard:ticket-switch")
  expect(brief("work")).toContain("@matomezu/taskboard:ticket-switch")
})
