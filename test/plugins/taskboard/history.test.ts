// チケットのロック・担当・担当に入ったときの知らせ・履歴（タスクボード）。書いた者はアクターから写し、履歴の題は taskboard の題の表の id

import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket"
import { HISTORY, type HistoryRecord, rowWorkrooms } from "../../../web/src/plugins/taskboard/ticket-history"
import { CORE_CATALOG, newStore, unmarked } from "../../support"

const LOG = "ticket-body-updated"
const A = (id: string) => `@matomezu/taskboard:${id}`
const PROJECT = "@matomezu/taskboard:project"
type Done = {
  ok: boolean
  reason?: string
  result?: Record<string, unknown>
  records?: readonly { record: Record<string, unknown> }[]
}
type On = { record: string }

function ready() {
  const store = newStore()
  const user = (action: string, args: unknown, on?: On) =>
    (store.actions.perform as unknown as (id: string, a: unknown, o?: On) => Done)(action, args, on)
  const room = (name: string) =>
    (user("@matomezu/base:workroom-add", { name, bird: "inko" }) as Done & { result: { workroom: string } }).result
      .workroom
  const as = (actor: Actor, action: string, args: unknown, on?: On) => {
    const s = store.state.getState()
    const world = {
      pages: {},
      folders: {},
      settings: s.settings,
      annotations: {},
      records: s.records,
      counters: s.counters,
    }
    return performIn(world, A(action), args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${Math.random()}`,
      now: "2026-11-12T00:00:00.000Z",
      today: "2026-11-12",
      actor,
    }) as unknown as Done
  }
  const table = (kind: string) => Object.values(store.state.getState().records[kind] ?? {}) as Record<string, unknown>[]
  user(A("project-add"), {})
  const project = (table(PROJECT)[0] as { id: string }).id
  const ticket = (
    user(A("ticket-add"), { project, name: "t", lane: "unsorted" }) as Done & { result: { ticket: string } }
  ).result.ticket
  return { store, user, room, as, table, project, ticket }
}
const ai = (workroom: string): Actor => ({ kind: "ai", workroom: { id: workroom } })

test("利用者が足せる履歴の行は本文の更新だけで、文を持たず、書いた者と時点が付く。題と文は受けない。履歴を書いても、チケットの最終更新は動かない", () => {
  const { table, ticket, user } = ready()
  const before = (table(TICKET.id)[0] as { updatedAt: string }).updatedAt
  expect(user(A(LOG), { ticket: "nothing" }).ok).toBe(false)
  expect(user(A(LOG), { ticket, topic: A("topic-plan"), text: "x" }).ok).toBe(false)
  expect(user(A(LOG), { ticket }).ok).toBe(true)
  const lines = table(HISTORY.id).filter(r => r.topic === A("topic-body"))
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatchObject({ ticket, text: "", by: { kind: "user" } })
  expect((table(TICKET.id)[0] as { updatedAt: string }).updatedAt).toBe(before)
})

test("AI は履歴の行を足せない（チケット履歴は人が見るための物）", () => {
  const { as, room, ticket } = ready()
  const id = room("ひよこ")
  expect(as(ai(id), LOG, { ticket })).toMatchObject({ ok: false })
})

test("起票した者はチケットに残る。担当は、あるワークルームだけを重ねずに付けられ、同じ並びなら最終更新は動かない", () => {
  const { user, table, room, ticket } = ready()
  const a = room("あ")
  const b = room("い")
  expect((table(TICKET.id)[0] as { createdBy: unknown }).createdBy).toEqual({ kind: "user" })
  expect(user(A("ticket-update"), { assignees: [a, a] }, { record: ticket }).ok).toBe(false)
  expect(user(A("ticket-update"), { assignees: ["nothing"] }, { record: ticket }).ok).toBe(false)
  expect(user(A("ticket-update"), { assignees: [b, a] }, { record: ticket }).ok).toBe(true)
  expect((table(TICKET.id)[0] as { assignees: string[] }).assignees).toEqual([b, a])
})

test("ロック中のチケットは直せず消せない。AI は掛けられるが外せない。履歴は足せる", () => {
  const { user, as, table, room, ticket } = ready()
  const id = room("ひよこ")
  expect(as(ai(id), "ticket-lock", {}, { record: ticket }).ok).toBe(true)
  expect(user(A("ticket-lock"), {}, { record: ticket }).ok).toBe(true)
  expect(user(A("ticket-update"), { name: "z" }, { record: ticket }).ok).toBe(false)
  expect(user(A("ticket-remove"), {}, { record: ticket }).ok).toBe(false)
  expect(as(ai(id), "ticket-unlock", {}, { record: ticket })).toMatchObject({ ok: false, reason: "not-allowed" })
  expect(user(A(LOG), { ticket }).ok).toBe(true)
  expect(table(HISTORY.id).filter(r => r.topic === A("topic-body"))).toHaveLength(1)
  expect(user(A("ticket-unlock"), {}, { record: ticket }).ok).toBe(true)
  expect(user(A("ticket-update"), { name: "z" }, { record: ticket }).ok).toBe(true)
})

// 知らせの文から id の印を外す
const unmarkedPayloads = (done: object) => ({
  ...done,
  payloads: (done as { payloads?: { text: string }[] }).payloads?.map(p => ({ ...p, text: unmarked(p.text) })),
})

test("AI がほかのワークルームを担当に入れると、そのワークルームの AI に知らせる（いなければ送らないだけ）。自分・もういた担当・利用者が行ったときは知らせない", () => {
  const { user, act, room, project } = completing()
  const me = room("あ")
  const other = room("い")
  const third = room("う")
  const added = act(ai(me), "ticket-add", { project, name: "x", lane: "作業中", assignees: [other, me] }) as Done & {
    payloads?: unknown
    result: { ticket: string }
  }
  expect(unmarkedPayloads(added)).toMatchObject({
    ok: true,
    payloads: [
      {
        to: { workroom: "い" },
        text: `Your workroom was assigned to the ticket T-0002 "x" (${added.result.ticket}) as its lead.`,
        noRecipient: "skip",
      },
    ],
  })
  const ticket = added.result.ticket
  // もういる担当には送らず、新しく入った分だけ（主担当でなければ as its lead は付かない）
  expect(
    unmarkedPayloads(act(ai(me), "ticket-update", { assignees: [other, me, third] }, { record: ticket })),
  ).toMatchObject({
    ok: true,
    payloads: [{ to: { workroom: "う" }, text: `Your workroom was assigned to the ticket T-0002 "x" (${ticket}).` }],
  })
  // 担当を変えないとき・自分だけを入れたときは送らない
  expect(
    (act(ai(me), "ticket-update", { name: "y" }, { record: ticket }) as { payloads?: unknown }).payloads,
  ).toBeUndefined()
  const mine = act(ai(me), "ticket-add", { project, name: "z", lane: "作業中", assignees: [me] }) as {
    payloads?: unknown
  }
  expect(mine.payloads).toBeUndefined()
  // 利用者が担当を付けても送らない（AI 間メッセージは AI が行うときだけ）
  expect(user("ticket-update", { assignees: [] }, { record: ticket }).ok).toBe(true)
  const byUser = user("ticket-update", { assignees: [other] }, { record: ticket }) as {
    ok: boolean
    payloads?: unknown
  }
  expect(byUser.ok).toBe(true)
  expect(byUser.payloads).toBeUndefined()
})

// チケットの完了（ticket-complete）: レーン・担当・チケット履歴が 1 回で、全部そろって変わる。
// store は利用者だけが行うので、AI としても行うここだけは、世界を自分で持って結果を当てていく
function completing() {
  let w: World = { pages: {}, folders: {}, settings: {}, annotations: {}, records: {}, counters: {} }
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: On) => {
    const done = performIn(w, action.includes(":") ? action : A(action), args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now: "2026-11-12T00:00:00.000Z",
      today: "2026-11-12",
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
  const table = (kind: string) => Object.values(w.records[kind] ?? {}) as Record<string, unknown>[]
  const room = (name: string) =>
    (user("@matomezu/base:workroom-add", { name, bird: "inko" }) as Done & { result: { workroom: string } }).result
      .workroom
  user("project-add", {})
  const projectRecord = () =>
    table(PROJECT)[0] as {
      id: string
      doneLane?: string
      lanes: { kind: string; id?: string; name?: string; prompt?: string }[]
    }
  const project = projectRecord().id
  const ticket = (user("ticket-add", { project, name: "t", lane: "unsorted" }) as Done & { result: { ticket: string } })
    .result.ticket
  const laneNamed = (name: string) => projectRecord().lanes.find(l => l.name === name)?.id as string
  return { act, user, table, room, project, ticket, projectRecord, laneNamed }
}

test("完了にすると、チケットは完了のレーンへ移り、担当が外れ、チケット履歴に完了の行（外した担当つき）が足される。1 回で全部", () => {
  const { user, table, room, ticket, projectRecord } = completing()
  const a = room("あ")
  const b = room("い")
  user("ticket-update", { assignees: [a, b] }, { record: ticket })
  const done = user("ticket-complete", {}, { record: ticket })
  expect(done).toMatchObject({ ok: true, result: { lane: projectRecord().doneLane, released: [a, b] } })
  expect(table(TICKET.id)[0]).toMatchObject({ lane: projectRecord().doneLane, assignees: [] })
  expect(table(HISTORY.id).filter(r => r.topic === A("topic-complete"))).toEqual([
    expect.objectContaining({ ticket, topic: A("topic-complete"), text: "", by: { kind: "user" }, released: [a, b] }),
  ])
})

test("完了は、完了のレーンの無いプロジェクトと、もう完了しているチケットは断る。完了のレーンへほかの道で入れることも、完了のチケットに担当を付けることも断る", () => {
  const { user, table, room, ticket, project, projectRecord, laneNamed } = completing()
  const a = room("あ")
  expect(projectRecord().doneLane).toBe(laneNamed("完了")) // 最初のプロジェクトの完了のレーンは、最初から決まっている
  // 完了のレーンへは、ticket-update でも ticket-add でも入れない
  expect(user("ticket-update", { lane: "完了" }, { record: ticket }).ok).toBe(false)
  expect(user("ticket-add", { project, name: "x", lane: "完了" }).ok).toBe(false)
  expect(table(TICKET.id)).toHaveLength(1)
  expect(user("ticket-complete", {}, { record: ticket }).ok).toBe(true)
  expect(user("ticket-complete", {}, { record: ticket }).ok).toBe(false) // もう完了している
  // 完了のレーンにいる間は担当を付けられない。出せば付けられる（担当は戻らない）
  expect(user("ticket-update", { assignees: [a] }, { record: ticket }).ok).toBe(false)
  expect(user("ticket-update", { name: "z" }, { record: ticket }).ok).toBe(true)
  expect(user("ticket-update", { lane: laneNamed("未着手") }, { record: ticket }).ok).toBe(true)
  expect((table(TICKET.id)[0] as { assignees: string[] }).assignees).toEqual([])
  expect(user("ticket-update", { assignees: [a] }, { record: ticket }).ok).toBe(true)
  // 完了のレーンが無いプロジェクトでは完了できない
  expect(user("project-update", { doneLane: "none" }, { record: project }).ok).toBe(true)
  expect(user("ticket-complete", {}, { record: ticket }).ok).toBe(false)
})

test("作業中の印のあるレーンは完了のレーンにできず、作業中の印は完了のレーンに付けられない", () => {
  const { user, project, projectRecord, laneNamed } = completing()
  const working = (lane: string) =>
    projectRecord().lanes.map(l => (l.kind === "lane" && l.id === lane ? { ...l, working: true } : l))
  const todo = laneNamed("未着手")
  const done = laneNamed("完了")
  expect(user("project-update", { lanes: working(done) }, { record: project }).ok).toBe(false)
  expect(user("project-update", { lanes: working(todo) }, { record: project }).ok).toBe(true)
  expect(user("project-update", { doneLane: todo }, { record: project }).ok).toBe(false)
  expect(user("project-update", { doneLane: done }, { record: project }).ok).toBe(true)
})

test("完了のレーンは、前と後のレーンにチケットがいないときだけ替わる（担当の有無によらない。行を消すのも同じ）。名前でも指せ、無いレーンは断る。空の完了のレーンを消すと none になる", () => {
  const { user, ticket, project, projectRecord, laneNamed } = completing()
  const todo = laneNamed("未着手")
  const done = laneNamed("完了")
  user("ticket-update", { lane: todo }, { record: ticket })
  const set = (doneLane: string) => user("project-update", { doneLane }, { record: project })
  expect(set("未着手").ok).toBe(false) // 新しい完了のレーンに、担当のいないチケットがいる
  expect(set("nothing").ok).toBe(false)
  user("ticket-update", { lane: "unsorted" }, { record: ticket })
  expect(set("未着手").ok).toBe(true)
  expect(projectRecord().doneLane).toBe(todo)
  // 前の完了のレーンにチケットがいる間は、ほかのレーン・none・行を消す、のどれでも替わらない
  expect(user("ticket-complete", {}, { record: ticket }).ok).toBe(true)
  const rest = () => projectRecord().lanes.filter(l => l.id !== todo)
  expect(set(done).ok).toBe(false)
  expect(set("none").ok).toBe(false)
  expect(user("project-update", { lanes: rest() }, { record: project }).ok).toBe(false)
  expect(projectRecord().doneLane).toBe(todo)
  // 空の完了のレーンを並びから省くと、完了のレーンは none になる
  user("ticket-update", { lane: "unsorted" }, { record: ticket })
  expect(user("project-update", { lanes: rest() }, { record: project }).ok).toBe(true)
  expect(projectRecord().doneLane).toBeUndefined()
})

test("完了の行は、チケット履歴に直に書けない（ticket-complete だけが書く）", () => {
  const { user, ticket, table } = completing()
  expect(user("ticket-body-updated", { ticket, topic: A("topic-complete"), text: "" }).ok).toBe(false)
  expect(table(HISTORY.id).filter(r => r.topic === A("topic-complete"))).toEqual([])
})

// 操作の中で自動で書く行: 1 回の操作で 1 行、変わりの無い操作は書かない
test("起票・取りかかり・移動・抜けたは、操作の中で 1 行ずつ自動で書く。変わりの無い操作は書かない", () => {
  const { act, user, table, room, ticket, laneNamed } = completing()
  const rows = (topic: string) => table(HISTORY.id).filter(r => r.topic === A(topic))
  expect(rows("topic-create")).toEqual([
    expect.objectContaining({ ticket, lane: "unsorted", text: "", by: { kind: "user" } }),
  ])
  const a = room("あ")
  const b = room("い")
  // 利用者が a に取りかからせる: レーンと担当の変わりも同じ 1 行に
  expect(user("ticket-start", { workroom: a }, { record: ticket }).ok).toBe(true)
  expect(rows("topic-start")).toEqual([
    expect.objectContaining({ workroom: a, lanes: { from: "unsorted", to: laneNamed("作業中") }, added: [a] }),
  ])
  // もう a のカレントチケットで、レーンも担当も変わらない取りかかりは書かない
  expect(act(ai(a), "ticket-start", {}, { record: ticket }).ok).toBe(true)
  expect(rows("topic-start")).toHaveLength(1)
  // 名前だけの直しは書かない。担当の付け外しは移動の 1 行
  expect(user("ticket-update", { name: "z" }, { record: ticket }).ok).toBe(true)
  expect(rows("topic-move")).toHaveLength(0)
  expect(act(ai(a), "ticket-update", { assignees: [b] }, { record: ticket }).ok).toBe(true)
  expect(rows("topic-move")).toEqual([
    expect.objectContaining({ added: [b], removed: [a], by: expect.objectContaining({ kind: "ai" }) }),
  ])
  // 抜けた（担当からも外れた）は 1 行
  expect(act(ai(b), "ticket-leave", { unassign: true }, { record: ticket }).ok).toBe(true)
  expect(rows("topic-leave")).toEqual([expect.objectContaining({ workroom: b, unassigned: true })])
})

test("閉じる頼みは、チケットの履歴に頼んだ AI の行を書く。郵便を消して頼みが消えても、行は残る", () => {
  const { act, user, table, room, ticket } = completing()
  const a = room("あ")
  user("ticket-start", { workroom: a }, { record: ticket })
  const ask = () => act(ai(a), "@matomezu/base:close-request-open", { title: "済み", body: "済みました" })
  expect(ask().ok).toBe(true)
  const asked = () => table(HISTORY.id).filter(r => r.topic === A("topic-close-ask"))
  expect(asked()).toEqual([
    expect.objectContaining({
      ticket,
      workroom: a,
      by: expect.objectContaining({ kind: "ai", workroom: expect.objectContaining({ id: a }) }),
    }),
  ])
  const mail = table("@matomezu/base:mail")[0] as { id: string }
  expect(user("@matomezu/base:mail-remove", {}, { record: mail.id }).ok).toBe(true)
  expect(ask().ok).toBe(true)
  expect(table("@matomezu/base:close-request")).toHaveLength(1)
  expect(asked()).toHaveLength(2)
})

const byAi = (id: string) => ({ kind: "ai" as const, workroom: { id, name: id, bird: "inko" } })
const line = (more: Partial<HistoryRecord> = {}): HistoryRecord => ({
  id: "r",
  ticket: "t1",
  topic: "@matomezu/taskboard:topic-move",
  text: "",
  at: "t",
  by: { kind: "user" },
  ...more,
})

test("行が関わるワークルームは、書いた AI と、行が名指すワークルーム（取りかかり・担当の付け外し・起票の担当・完了で外した担当）", () => {
  expect(rowWorkrooms(line({ by: byAi("m"), added: ["a"], removed: ["b"] }))).toEqual(["m", "a", "b"])
  expect(rowWorkrooms(line({ workroom: "a", by: byAi("a") }))).toEqual(["a"])
  expect(rowWorkrooms(line({ assignees: ["a", "b"] }))).toEqual(["a", "b"])
  expect(rowWorkrooms(line({ released: ["c"] }))).toEqual(["c"])
  expect(rowWorkrooms(line())).toEqual([])
})

test("本文に足すとき notify で名指したワークルームの AI に、足した文を知らせる（いなければ、その 1 通だけ送らずに結果の知らせに載せる。担当に入れた知らせと同じ送り先は 1 通にまとめる）", () => {
  const { user, act, room, project } = completing()
  const me = room("あ")
  const other = room("い")
  const third = room("う")
  const added = act(ai(me), "ticket-add", { project, name: "x", lane: "作業中", assignees: [me] }) as Done & {
    result: { ticket: string }
  }
  const ticket = added.result.ticket
  const ref = `T-0002 "x" (${ticket})`
  const told = (head: string) =>
    `${head}This was appended to the body of the ticket ${ref}, naming your workroom:\n約束`
  // 名前でも id でも名指せる。送り手は行った AI（payloads）で、送り先に AI がいなければ、その 1 通だけ送らずに知らせる
  expect(
    unmarkedPayloads(act(ai(me), "ticket-update", { bodyAppend: "約束", notify: ["い", third] }, { record: ticket })),
  ).toMatchObject({
    ok: true,
    payloads: [
      { to: { workroom: "い" }, text: told(""), noRecipient: "report" },
      { to: { workroom: "う" }, text: told(""), noRecipient: "report" },
    ],
  })
  // 同じ書き込みで担当に入れたワークルームは、担当の知らせを頭に付けて 1 通に
  const both = act(
    ai(me),
    "ticket-update",
    { bodyAppend: "約束", notify: [other], assignees: [me, other, third] },
    { record: ticket },
  )
  expect(both).toMatchObject({ ok: true })
  expect((both as Done & { payloads: unknown[] }).payloads).toHaveLength(2)
  expect(unmarkedPayloads(both)).toMatchObject({
    payloads: [
      { to: { workroom: "う" }, text: `Your workroom was assigned to the ticket ${ref}.`, noRecipient: "skip" },
      {
        to: { workroom: "い" },
        text: told(`Your workroom was assigned to the ticket ${ref}.\n`),
        noRecipient: "report",
      },
    ],
  })
  // ほかのホストのワークルームは名前とホストエイリアスの組で名指し、文にチケットの id を載せない（届かなければ matomezu が書いた AI に知らせるので、noRecipient は無い）
  const mixed = act(
    ai(me),
    "ticket-update",
    { bodyAppend: "約束", notify: ["い", { workroom: "つばめ", host: "LB" }] },
    { record: ticket },
  ) as Done & { payloads: Record<string, unknown>[] }
  expect(unmarkedPayloads(mixed).payloads as unknown[]).toEqual([
    { to: { workroom: "い" }, text: told(""), noRecipient: "report", plugin: expect.any(String) },
    {
      to: { workroom: "つばめ", host: "LB" },
      text: `This was appended to the body of the ticket T-0002 "x", naming your workroom:\n約束`,
      plugin: expect.any(String),
    },
  ])
  // 断る: bodyAppend が無い・自分・同じ物を 2 度・無いワークルーム・利用者
  const accepted = (args: Record<string, unknown>, by = ai(me)) =>
    (act(by, "ticket-update", args, { record: ticket }) as { ok: boolean }).ok
  expect(accepted({ name: "y", notify: [other] })).toBe(false)
  expect(accepted({ bodyAppend: "a", notify: [me] })).toBe(false)
  expect(accepted({ bodyAppend: "a", notify: [other, "い"] })).toBe(false)
  expect(accepted({ bodyAppend: "a", notify: ["え"] })).toBe(false)
  const swallow = { workroom: "つばめ", host: "LB" }
  expect(accepted({ bodyAppend: "a", notify: [swallow, { ...swallow }] })).toBe(false)
  expect(accepted({ bodyAppend: "a", notify: [swallow, { workroom: "つばめ", host: "LC" }] })).toBe(true)
  expect(user("ticket-update", { bodyAppend: "a", notify: [other] }, { record: ticket }).ok).toBe(false)
})
