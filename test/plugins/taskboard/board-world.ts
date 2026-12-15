// タスクボードのテストの板: 書庫とレコードを持つ状態にアクションを行って重ねる物と、チケットを 1 つ完了にした板（リリースノートとプロジェクトアーカイブのテストが使う）

import { expect } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import type { Annotation } from "../../../web/src/core/annotation"
import { backyardIdOf } from "../../../web/src/core/folders"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { recordAnnotationsIn } from "../../../web/src/core/record-annotation"
import { REMOVED, withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { PROJECT, type Project } from "../../../web/src/plugins/taskboard/project"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket/ticket"
import { CORE_CATALOG, libraryWith } from "../../support"

export const A = (id: string) => `@matomezu/taskboard:${id}`
type Done = PerformedIn & {
  result?: Record<string, unknown>
  hostMessages?: readonly { workroom: string; text: string }[]
}

// 書いた物（行・レコード）を状態に重ねる
const withRows = <T>(rows: Record<string, T>, changes: Record<string, unknown> | undefined) => {
  const next = { ...rows }
  for (const [id, row] of Object.entries(changes ?? {})) {
    if (row === REMOVED) delete next[id]
    else next[id] = row as T
  }
  return next
}

// history なら、ワーカーブックのバックヤードも置く
export function board({ history = false } = {}) {
  const library = libraryWith([])
  const yards = [A("project-info"), ...(history ? [TICKETS_HISTORY.id] : [])]
  let w: World = {
    pages: library.pages,
    folders: {
      ...library.folders,
      ...Object.fromEntries(
        yards.map(mark => [
          backyardIdOf(mark),
          { folderRole: "backyard", id: backyardIdOf(mark), backyard: mark, lineup: [] },
        ]),
      ),
    },
    settings: {},
    annotations: {},
    records: {},
    counters: {},
  }
  // レコードのアノテーション（種類 → id → 並び）
  let notes: Record<string, Record<string, readonly Annotation[]>> = {}
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: { record: string; subject?: string }) => {
    w = { ...w, recordAnnotations: recordAnnotationsIn(notes) }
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
    if (done.ok)
      for (const r of done.recordAnnotations ?? [])
        notes = { ...notes, [r.subject]: { ...notes[r.subject], [r.id]: r.annotations } }
    return done
  }
  const user = (action: string, args: unknown, on?: { record: string }) => act(USER, action, args, on)
  user("project-add", { name: "P", prefix: "T-" })
  const project = () => Object.values(w.records[PROJECT.id] ?? {})[0] as Project
  const ticket = (args: Record<string, unknown> = {}) =>
    user("ticket-add", { project: project().id, name: "t", lane: "unsorted", ...args }).result?.ticket as string
  const record = (id: string) =>
    w.records[TICKET.id]?.[id] as { releaseNote?: unknown; completedAt?: string; lane: string }
  const laneNamed = (name: string) =>
    (project().lanes.find(l => l.kind === "lane" && l.name === name) as { id: string } | undefined)?.id as string
  const room = (name: string) =>
    user("@matomezu/base:workroom-add", { name, bird: "@matomezu/base:bird-kind-inko" }).result?.workroom as string
  const notesOf = (subject: string, id: string) => notes[subject]?.[id] ?? []
  return { act, user, room, ticket, project, record, laneNamed, notesOf, world: () => w }
}

export const ai = (workroom: string): Actor => ({ kind: "ai", workroom: { id: workroom } })
const ADMIN_SET = "@matomezu/base:admin-set"
// release-note-write に渡す、記入済みの行
export const written = (text: string) => ({ state: "written", text })

// チケットを 1 つ ticket-complete で完了にした板（管理者のワークルーム admin と、ほかのワークルーム other）
export function completed() {
  const b = board()
  const admin = b.room("admin")
  const other = b.room("other")
  expect(b.user(ADMIN_SET, { workroom: admin }).ok).toBe(true)
  const t = b.ticket()
  const done = b.user("ticket-complete", {}, { record: t })
  return { ...b, admin, other, t, done }
}
