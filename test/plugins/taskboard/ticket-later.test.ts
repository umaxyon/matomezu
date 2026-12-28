// チケットの後読みフィールド（完了したチケットの本文）: 窓が本文を持っていない行でも、定義の関数の答えと、本文に関わらないアクションの結果が、
// 全部のレコードのときと同じ。本文を書き戻すアクションは、needs-rows でそのチケットを名指す
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { isUnheldRecord, unheldRecordOf } from "../../../web/src/core/held-records"
import { performIn, type World } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf, windowRow } from "../../../web/src/core/record-source"
import { NO_RECORD } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { STORY } from "../../../web/src/plugins/taskboard/story"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket"
import { CORE_CATALOG } from "../../support"
import { A, completed } from "./board-world"

const BODY = "閉じたあとは、開くまで窓に来ない文"

const lighten = (rows: Readonly<Record<string, unknown>> = {}) =>
  Object.fromEntries(
    Object.entries(rows).map(([id, r]) => [id, unheldRecordOf(TICKET.heldLater, r as Record<string, unknown>)]),
  )

// 完了したチケット done（ストーリー story の中）と、完了していないチケット open の在る板。whole は全部のレコード、light は窓の行
function boards() {
  const b = completed()
  const story = b.user("story-add", { project: b.project().id, name: "s", pos: { x: 0, y: 0 } }).result?.story as string
  expect(b.user("ticket-update", { body: BODY, story }, { record: b.t }).ok).toBe(true)
  const open = b.ticket({ body: BODY, story })
  const whole = b.world()
  const light: World = { ...whole, records: { ...whole.records, [TICKET.id]: lighten(whole.records[TICKET.id]) } }
  return { whole, light, done: b.t, open, story, project: b.project() }
}

const run = (world: World, action: string, args: unknown, on?: { record: string }) => {
  let n = 0
  return performIn(world, A(action), args, on, {
    catalog: CORE_CATALOG,
    controlCenter: BUILTIN_CONTROL_CENTER as never,
    lang: "ja",
    newId: () => `new${++n}`,
    now: "2026-12-04T00:00:00.000Z",
    today: "2026-12-04",
    actor: USER,
  })
}

test("後読みになるのは、完了したチケットの本文だけ", () => {
  const { light, done, open } = boards()
  const rows = light.records[TICKET.id] as Record<string, { body?: string }>
  expect(isUnheldRecord(rows[done])).toBe(true)
  expect(rows[done]?.body).toBeUndefined()
  expect(isUnheldRecord(rows[open])).toBe(false)
  expect(rows[open]?.body).toBe(BODY)
})

test("本文を持っていない行でも、チケットの定義の関数は、全部のレコードのときと同じに答える", () => {
  const { whole, light, done } = boards()
  const def = CORE_CATALOG.subjects.get(TICKET.id) as unknown as Record<string, (...args: unknown[]) => unknown>
  const answers = (world: World) => {
    const row = world.records[TICKET.id]?.[done]
    const read = readerOf(CORE_CATALOG, sourceOf(world.records), [TICKET.id, PROJECT.id, STORY.id])
    expect(windowRow(TICKET, row)).not.toBe(NO_RECORD)
    return {
      refers: def.refers?.(row),
      keys: Object.values(def.keys as unknown as Record<string, { of(t: unknown): unknown }>).map(k => k.of(row)),
      projectOf: def["@matomezu/project-glossary:project-of"]?.(row),
      closed: def.workClosed?.(row),
      name: def.workRecordName?.(row, read),
      unannounced: def.workUnannounced?.(row, read),
      brief: def.aiBrief?.(row, { record: read.record }),
      quick: JSON.stringify(def.quickActions?.(row, read)),
    }
  }
  const full = answers(whole)
  expect(full.closed).toBe(true)
  expect(full.projectOf).toBeDefined()
  expect(answers(light)).toEqual(full)
})

test("完了したチケットを書き戻すアクションは、needs-rows でそのチケットを名指す", () => {
  const { whole, light, done, story, project } = boards()
  const lane = project.lanes.find(l => l.kind === "lane" && l.id !== project.doneLane) as { id: string }
  const cases: [string, unknown, { record: string }?][] = [
    ["ticket-update", { lane: lane.id }, { record: done }],
    ["ticket-update", { name: "新しい名前" }, { record: done }],
    ["ticket-lock", {}, { record: done }],
    ["release-note-write", { ticket: done, releaseNote: { state: "skipped" } }],
    ["story-remove", {}, { record: story }],
  ]
  for (const [action, args, on] of cases) {
    expect({ action, ok: run(whole, action, args, on).ok }).toEqual({ action, ok: true })
    expect({ action, answer: run(light, action, args, on) }).toEqual({
      action,
      answer: { ok: false, reason: "needs-rows", books: [], records: [{ subject: TICKET.id, id: done }] },
    })
  }
})

test("完了したチケットの本文に触れないアクションは、本文を持っていなくても、同じ結果で行える", () => {
  const { whole, light, open, project } = boards()
  const cases: [string, unknown, { record: string }?][] = [
    ["ticket-add", { project: project.id, name: "n", lane: "unsorted" }],
    ["ticket-update", { name: "新しい名前" }, { record: open }],
    ["ticket-complete", {}, { record: open }],
    ["project-close", {}, { record: project.id }],
  ]
  for (const [action, args, on] of cases) {
    const full = run(whole, action, args, on)
    expect({ action, ok: full.ok }).toEqual({ action, ok: true })
    expect({ action, answer: run(light, action, args, on) }).toEqual({ action, answer: full })
  }
})

test("プロジェクトを消すと、本文を持っていない完了したチケットも一緒に消える", () => {
  const { light, done, project } = boards()
  const closed = run(light, "project-close", {}, { record: project.id })
  if (!closed.ok) throw new Error("project-close")
  const records = {
    ...light.records,
    [PROJECT.id]: { [project.id]: { ...project, closed: true } },
  }
  const removed = run({ ...light, records }, "project-remove", {}, { record: project.id })
  if (!removed.ok) throw new Error(JSON.stringify(removed))
  expect(JSON.stringify(removed.records)).toContain(done)
})
