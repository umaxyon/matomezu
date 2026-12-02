// リリースノート（タスクボード）: ticket-complete で完了したチケットは、リリースノートの未記入（releaseNote pending）になり、
// 完了のレーンから出すと外れる。完了のレーンを付け替えて完了になったチケットは載らない
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { REMOVED, withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { PROJECT, type Project } from "../../../web/src/plugins/taskboard/project"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket/ticket"
import { CORE_CATALOG } from "../../support"

const A = (id: string) => `@matomezu/taskboard:${id}`
type Done = PerformedIn & { result?: Record<string, unknown> }

// 書いた物（行・レコード）を世界に重ねる
const withRows = <T>(rows: Record<string, T>, changes: Record<string, unknown> | undefined) => {
  const next = { ...rows }
  for (const [id, row] of Object.entries(changes ?? {})) {
    if (row === REMOVED) delete next[id]
    else next[id] = row as T
  }
  return next
}

export function board() {
  let w: World = { pages: {}, folders: {}, settings: {}, annotations: {}, records: {}, counters: {} }
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: { record: string }) => {
    const done = performIn(w, action.includes(":") ? action : A(action), args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now: "2026-12-03T00:00:00.000Z",
      today: "2026-12-03",
      actor,
    }) as Done
    if (done.ok)
      w = {
        ...w,
        pages: withRows(w.pages, done.changes?.pages as Record<string, unknown> | undefined),
        folders: withRows(w.folders, done.changes?.folders as Record<string, unknown> | undefined),
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
      }
    return done
  }
  const user = (action: string, args: unknown, on?: { record: string }) => act(USER, action, args, on)
  user("project-add", {})
  const project = () => Object.values(w.records[PROJECT.id] ?? {})[0] as Project
  const ticket = (args: Record<string, unknown> = {}) =>
    user("ticket-add", { project: project().id, name: "t", ...args }).result?.ticket as string
  const record = (id: string) => w.records[TICKET.id]?.[id] as { releaseNote?: unknown; lane: string }
  const laneNamed = (name: string) => project().lanes.find(l => l.kind === "lane" && l.name === name)?.id as string
  return { act, user, ticket, project, record, laneNamed, world: () => w }
}

test("ticket-complete で完了すると未記入になり、完了のレーンから出すと外れる。索引キー releaseNote は状態", () => {
  const b = board()
  const t = b.ticket()
  expect(b.record(t).releaseNote).toBeUndefined()
  expect(b.user("ticket-complete", {}, { record: t }).ok).toBe(true)
  expect(b.record(t).releaseNote).toEqual({ state: "pending" })
  const key = CORE_CATALOG.subjects.get(TICKET.id)?.keys?.releaseNote
  expect(key?.of(b.record(t) as never)).toBe("pending")
  // 完了のレーンにいる間の直しでは残る
  expect(b.user("ticket-update", { name: "z" }, { record: t }).ok).toBe(true)
  expect(b.record(t).releaseNote).toEqual({ state: "pending" })
  expect(b.user("ticket-update", { lane: b.laneNamed("未着手") }, { record: t }).ok).toBe(true)
  expect(b.record(t).releaseNote).toBeUndefined()
})

test("完了のレーンを付け替えて完了になったチケットは、リリースノートに載らない", () => {
  const b = board()
  const t = b.ticket({ lane: "未着手" })
  expect(b.user("project-update", { doneLane: b.laneNamed("未着手") }, { record: b.project().id }).ok).toBe(true)
  expect(b.record(t).releaseNote).toBeUndefined()
})
