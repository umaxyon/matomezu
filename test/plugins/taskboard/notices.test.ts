// カレントワークとチケットの担当の変わりの知らせ（常駐メッセージ）と、チケットの作業が終わったか（workClosed から base が導く）。
// カレントチケットが変わったワークルームと、担当に別のワークルームが入ったチケットの前からの担当へ知らせる。完了のレーンに入ったときだけ作業が終わる
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { workEnded } from "../../../web/src/plugins/base/participant/worker-book-follow"
import { PROJECT, type Project } from "../../../web/src/plugins/taskboard/project"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket/ticket"
import { CORE_CATALOG } from "../../support"
import { fullTicket } from "../../taskboard-fixtures"

const A = (id: string) => `@matomezu/taskboard:${id}`
type Done = Extract<PerformedIn, { ok: true }> & { result: Record<string, unknown> }
const ai = (workroom: string): Actor => ({ kind: "ai", workroom: { id: workroom } })

function board() {
  let w: World = { pages: {}, folders: {}, settings: {}, annotations: {}, records: {}, counters: {} }
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: { record: string }) => {
    const done = performIn(w, action.includes(":") ? action : A(action), args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "en",
      newId: () => `n${++n}`,
      now: "2026-11-23T00:00:00.000Z",
      today: "2026-11-23",
      actor,
    })
    if (!done.ok) throw new Error(`${action}: ${JSON.stringify(done)}`)
    w = {
      ...w,
      ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
      counters: withCounters(w.counters, done.counters),
    }
    return done as Done
  }
  const user = (action: string, args: unknown, on?: { record: string }) => act(USER, action, args, on)
  const room = (name: string) =>
    user("@matomezu/base:workroom-add", { name, bird: "@matomezu/base:bird-kind-inko" }).result.workroom as string
  user("project-add", { name: "P", prefix: "T-" })
  const project = () => Object.values(w.records[PROJECT.id] ?? {})[0] as Project
  const ticket = (args: Record<string, unknown> = {}) =>
    user("ticket-add", { project: project().id, name: "t", lane: "unsorted", ...args }).result.ticket as string
  return { act, user, room, ticket, project }
}

test("カレントチケットが変わるたびに、そのワークルームへ常駐メッセージを返す（担当に入れた・作業中のレーンへ動かした・抜けた）", () => {
  const b = board()
  const r = b.room("r")
  const t = b.ticket({ lane: "Doing", assignees: [r] })
  // 担当に入れて作業中のレーンに入ったので、カレントチケットになった
  const texts = (d: Done) => (d.hostMessages ?? []).filter(m => m.workroom === r).map(m => m.text)
  expect(texts(b.act(USER, "ticket-update", { name: "t2" }, { record: t }))).toEqual([])
  const left = b.act(ai(r), "ticket-leave", {}, { record: t })
  expect(texts(left)).toEqual([expect.stringContaining("no current work")])
  const started = b.act(ai(r), "ticket-start", {}, { record: t })
  expect(texts(started)).toEqual([expect.stringContaining("Your current work is now")])
  // 今の作業の相談はワーカーブックへ、と伝える
  expect(texts(started)[0]).toContain("add a page to that worker book with worker-page-add instead of making a book")
})

// ワークルーム w への常駐メッセージの文
const to = (d: Done, w: string) => (d.hostMessages ?? []).filter(m => m.workroom === w).map(m => m.text)

test("担当に別のワークルームが入ったら、前からの担当へ知らせる（入ったワークルームには送らない）", () => {
  const b = board()
  const r = b.room("r")
  const s = b.room("s")
  const t = b.ticket({ lane: "Doing", assignees: [r] })
  const done = b.user("ticket-update", { assignees: [r, s] }, { record: t })
  const assigned = (done.hostMessages ?? []).filter(m => m.text.startsWith("Another workroom"))
  expect(assigned.map(m => m.workroom)).toEqual([r])
  expect(assigned[0]?.text).toContain("(s)")
})

test("担当の変わりは、誰が変えても、入った・外れたワークルームと管理者へ 1 通ずつ知らせる", () => {
  const b = board()
  const admin = b.room("admin")
  const busy = b.room("busy")
  const free = b.room("free")
  b.user("@matomezu/base:admin-set", { workroom: admin })
  b.ticket({ lane: "Doing", assignees: [busy] })
  const t = b.ticket({ lane: "To do" })
  // 作業中のワークルームを担当に足す: 担当に入った知らせ（今の作業はそのまま）と、管理者への知らせ
  const added = b.user("ticket-update", { assignees: [busy], lane: "Doing" }, { record: t })
  expect(to(added, busy)).toEqual([expect.stringContaining("Your workroom was assigned to the ticket")])
  expect(to(added, busy)[0]).toContain("as its lead")
  expect(to(added, admin)).toEqual([expect.stringContaining("busy was assigned to the ticket")])
  // AI が変えても同じ。空いているワークルームは今の作業がこのチケットになるので、本人へも管理者へも作業が替わった知らせだけ
  const byAi = b.act(ai(busy), "ticket-update", { assignees: [busy, free] }, { record: t })
  expect(to(byAi, free)).toEqual([expect.stringContaining("Your current work is now")])
  expect(to(byAi, admin)).toEqual([expect.stringContaining("The current work of workrooms changed")])
  expect(to(byAi, busy)).toEqual([expect.stringContaining("Another workroom (free)")])
  // AI 間メッセージで二重に送らない
  expect((byAi as { payloads?: unknown }).payloads).toBeUndefined()
  // 外す: 外れたワークルームと管理者へ
  const removed = b.user("ticket-update", { assignees: [free] }, { record: t })
  expect(to(removed, busy)).toEqual([expect.stringContaining("taken off the assignees")])
  expect(to(removed, admin)).toEqual([expect.stringContaining("busy was taken off the assignees")])
})

test("管理者そのものが入った・外れたときは、管理者へ 1 通だけ。管理者がいなければ管理者へは送らない", () => {
  const b = board()
  const admin = b.room("admin")
  b.ticket({ lane: "Doing", assignees: [admin] })
  const t = b.ticket({ lane: "To do" })
  b.user("@matomezu/base:admin-set", { workroom: admin })
  const added = b.user("ticket-update", { assignees: [admin], lane: "Doing" }, { record: t })
  expect(to(added, admin)).toEqual([expect.stringContaining("Your workroom was assigned")])
  const removed = b.user("ticket-update", { assignees: [] }, { record: t })
  expect(to(removed, admin)).toEqual([expect.stringContaining("Your workroom was taken off")])
  b.user("@matomezu/base:admin-set", { workroom: "none" }, { record: "admin" })
  const s = b.room("s")
  const alone = b.user("ticket-update", { assignees: [s] }, { record: t })
  expect((alone.hostMessages ?? []).filter(m => m.workroom !== s)).toEqual([])
})

test("作業中のレーンの外で空いているワークルームを担当に入れたら、担当に入った知らせを送る（今の作業にはならない）", () => {
  const b = board()
  const r = b.room("r")
  const done = b.user("ticket-add", { project: b.project().id, name: "t", lane: "To do", assignees: [r] })
  expect(to(done as Done, r)).toEqual([expect.stringContaining("Your workroom was assigned")])
})

test("完了で担当を外したときと、チケットを消したときは、担当の知らせを送らない", () => {
  const b = board()
  const admin = b.room("admin")
  const r = b.room("r")
  b.user("@matomezu/base:admin-set", { workroom: admin })
  const t = b.ticket({ lane: "Doing", assignees: [r] })
  const completed = b.user("ticket-complete", {}, { record: t })
  expect((completed.hostMessages ?? []).filter(m => m.text.includes("assignees"))).toEqual([])
  // 消せるのは完了の物だけ（完了で担当は外れている）
  const t2 = b.ticket({ lane: "To do", assignees: [r] })
  b.user("ticket-complete", {}, { record: t2 })
  const removed = b.user("ticket-remove", {}, { record: t2 })
  expect(removed.ok).toBe(true)
  expect((removed.hostMessages ?? []).filter(m => m.text.includes("assign"))).toEqual([])
})

test("チケットの作業は、閉じた時点（completedAt）を持ったときだけ終わる（完了のレーンの中で直しても終わらない）", () => {
  const read = readerOf(CORE_CATALOG, sourceOf({}), [])
  const ticket = (completedAt?: string) => fullTicket({ lane: "x", ...(completedAt ? { completedAt } : {}) })
  const ends = (before: unknown, after: unknown) => workEnded(CORE_CATALOG, read, TICKET.id, before, after)
  expect(ends(ticket(), ticket("2026-12-03T00:00:00.000Z"))).toBe(true)
  expect(ends(ticket("2026-12-03T00:00:00.000Z"), ticket("2026-12-03T00:00:00.000Z"))).toBe(false)
  expect(ends(ticket(), ticket())).toBe(false)
  expect(TICKET.workClosedReads).toBeUndefined()
})

test("カレントチケットが終わり、担当で作業中のレーンに 2 枚以上残れば、その並びを知らせ、どれにするかを利用者に聞くように言う", () => {
  const b = board()
  const r = b.room("r")
  const t1 = b.ticket({ lane: "Doing", assignees: [r] })
  const t2 = b.ticket({ lane: "Doing", assignees: [r] })
  const t3 = b.ticket({ lane: "Doing", assignees: [r] })
  const texts = (d: Done) => (d.hostMessages ?? []).filter(m => m.workroom === r).map(m => m.text)
  const [text] = texts(b.user("ticket-complete", {}, { record: t1 }))
  expect(text).toContain("no current work")
  expect(text).toContain("Ask the user which one")
  expect(text).toContain(t2)
  expect(text).toContain(t3)
  expect(text).not.toContain(t1)
})

test("今の作業がこのチケットだったワークルームを担当から外すと、担当の知らせは送らない（作業が替わった知らせが届く）", () => {
  const b = board()
  const r = b.room("r")
  const t = b.ticket({ lane: "Doing", assignees: [r] })
  const done = b.act(USER, "ticket-update", { assigneesRemove: [r] }, { record: t })
  const texts = (done.hostMessages ?? []).filter(m => m.workroom === r).map(m => m.text)
  expect(texts).toHaveLength(1)
  expect(texts[0]).not.toContain("taken off the assignees")
})

test("試験用プロジェクトのチケットの事は、担当の AI にだけ知らせ、管理者には知らせない。引継ぎ対象チケットにもしない", () => {
  const b = board()
  const r = b.room("r")
  const admin = b.room("admin")
  b.user("@matomezu/base:admin-set", { workroom: admin })
  const made = b.user("project-add", { name: "試験", trial: true }).result as {
    project: string
    lanes: { id: string }[]
  }
  const lane = made.lanes[1]?.id
  const added = b.user("ticket-add", { project: made.project, name: "t", lane, assignees: [r] })
  expect(to(added, r)).toEqual([expect.stringContaining("Your current work is now")])
  expect(to(added, admin)).toEqual([])
  // 完了: 担当には作業が無くなった事だけ（引継ぎの文は無い）、管理者にはリリースノートの知らせも無い
  const ended = b.user("ticket-complete", {}, { record: added.result.ticket as string })
  expect(to(ended, r)).toEqual([expect.stringContaining("no current work now")])
  expect(to(ended, r)[0]).not.toContain("Do not start other work")
  expect(to(ended, admin)).toEqual([])
  // 試験の作業から、ふつうの作業に替わったときは、管理者には空きから替わったと知らせる
  const again = b.user("ticket-add", { project: made.project, name: "t2", lane, assignees: [r] }).result
    .ticket as string
  const real = b.ticket({ lane: "Doing", assignees: [r] })
  const switched = b.act(ai(r), "ticket-start", {}, { record: real })
  expect(to(switched, admin)).toEqual([expect.stringContaining("r: its current work is now T-0001 t.")])
  expect(again).not.toBe(real)
})

test("試験用プロジェクトは、利用者の画面だけが作れる", () => {
  const b = board()
  const r = b.room("r")
  expect(() => b.act(ai(r), "project-add", { name: "x", trial: true })).toThrow("only for the user's screen")
})
