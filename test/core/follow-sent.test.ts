// 送ったアノテーションを見るフォローステップ（core/def/follow-step.ts の SentFollowStepDef・core/mediator/follow.ts）: アノテーションが対象のアクションが、
// 送り先を持つアノテーションを足した・送り直した・送り先を変えた事に、1 件ずつ、送り先のワークルーム・アノテーション・付いている所を渡して応じる。
// 消しただけのアノテーションには応じない。読まれた伝言の文を直して送り直せば、また応じる。レコードに付けた物にも、種類と id を渡して応じる
import { expect, test } from "bun:test"
import { z } from "zod"
import { pagesOf } from "../../web/src/core/book"
import type { FollowedSentAnnotation, SentFollowStepDef } from "../../web/src/core/def/follow-step"
import type { SubjectDef } from "../../web/src/core/def/subject"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { defineBuiltin } from "../../web/src/store/plugin"
import { createMatomezuInstance } from "../../web/src/store/store"
import { SAMPLE_BOOKS } from "../sample-books"
import { joinedWorkroom, sequence, showFirstBook } from "../support"

const LOG = "@ex/sent:log"

const LOG_SUBJECT = {
  id: LOG,
  title: "@matomezu/base:Language",
  aiDescription: "log",
  record: z.strictObject({ id: z.string().min(1), label: z.string() }),
} as unknown as SubjectDef

// 応じたアノテーションごとに（文が変われば別に）、送り先と付いている所を書き残す
const where = (c: FollowedSentAnnotation) =>
  "page" in c.on
    ? `${c.on.page}/${c.on.folder ?? "-"}`
    : "book" in c.on
      ? `book/${c.on.book}`
      : `${c.on.subject}/${c.on.record}`
const textOf = (c: FollowedSentAnnotation) => (c.annotation.props as { text?: string }).text ?? ""
const STEP: SentFollowStepDef = {
  watches: { sentAnnotations: true },
  writes: [LOG as never],
  follow: c => ({
    records: [
      {
        subject: LOG as never,
        id: `${c.annotation.id}:${textOf(c)}`,
        record: {
          id: `${c.annotation.id}:${textOf(c)}`,
          label: `${c.workroom} ${c.annotation.annotation} ${where(c)}`,
        } as never,
      },
    ],
  }),
}

function ready() {
  const store = createMatomezuInstance({
    plugins: [...BUILTIN, defineBuiltin({ id: "@ex/sent", subjects: [LOG_SUBJECT], followSteps: [STEP] } as never)],
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: SAMPLE_BOOKS,
    lang: "ja",
    newId: sequence(),
  })
  showFirstBook(store)
  store.actions.resizeStage("s1", { w: 1400, h: 1000 })
  const page = pagesOf(store.state.getState().books.b1 as never)[0]!.id
  const placed = store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 40, y: 40 } },
    { page },
  )
  const item = placed.ok ? (placed.result as { item: string }).item : ""
  const room = joinedWorkroom(store)
  const logs = () =>
    Object.values((store.state.getState().records[LOG] ?? {}) as Record<string, { label: string }>).map(r => r.label)
  return { store, page, item, room, logs }
}

test("伝言とマークを送ると、送り先と付いているページ・入れているフォルダを渡して応じる", () => {
  const { store, page, item, room, logs } = ready()
  const done = store.actions.perform(
    "@matomezu/base:note-add",
    { workroom: room, anchors: [item], text: "見て", removeOnRead: false },
    { page },
  )
  expect(done.ok).toBe(true)
  expect(logs()).toEqual([`${room} @matomezu/base:note ${page}/b1`])
  expect(store.actions.perform("@matomezu/base:mark-add", { workroom: room, anchors: [item] }, { page }).ok).toBe(true)
  expect(logs()).toEqual([`${room} @matomezu/base:note ${page}/b1`, `${room} @matomezu/base:mark ${page}/b1`])
})

test("消しただけのアノテーションには応じない", () => {
  const { store, page, item, room, logs } = ready()
  const done = store.actions.perform(
    "@matomezu/base:note-add",
    { workroom: room, anchors: [item], text: "見て", removeOnRead: false },
    { page },
  )
  const note = done.ok ? (done.result as { note: string }).note : ""
  const before = logs()
  expect(store.actions.perform("@matomezu/base:note-remove", { note }, { page }).ok).toBe(true)
  expect(logs()).toEqual(before)
})

test("読まれた伝言の文を直して送り直すと、また応じる", () => {
  const { store, page, item, room, logs } = ready()
  const done = store.actions.perform(
    "@matomezu/base:note-add",
    { workroom: room, anchors: [item], text: "見て", removeOnRead: false },
    { page },
  )
  const note = done.ok ? (done.result as { note: string }).note : ""
  expect(store.actions.perform("@matomezu/base:note-read", { note }, { page }).ok).toBe(true)
  expect(logs()).toHaveLength(1)
  expect(store.actions.perform("@matomezu/base:note-update", { note, text: "直して" }, { page }).ok).toBe(true)
  expect(logs()).toEqual([`${room} @matomezu/base:note ${page}/b1`, `${room} @matomezu/base:note ${page}/b1`])
})

test("レコードに付けた伝言には、レコードの種類と id を渡して応じる", () => {
  const { store, room, logs } = ready()
  const perform = store.actions.perform as unknown as (
    id: string,
    args: unknown,
    on?: unknown,
  ) => { ok: boolean; result: Record<string, string> }
  const project = perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result.project as string
  const ticket = perform("@matomezu/taskboard:ticket-add", { project, name: "widget", lane: "unsorted" }).result
    .ticket as string
  const done = perform(
    "@matomezu/base:note-add",
    { workroom: room, anchors: [ticket], text: "見て", removeOnRead: false },
    { record: ticket, subject: "@matomezu/taskboard:ticket" },
  )
  expect(done.ok).toBe(true)
  expect(logs()).toEqual([`${room} @matomezu/base:note @matomezu/taskboard:ticket/${ticket}`])
})
