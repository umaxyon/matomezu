// 送ったアノテーションを見るフォローステップ（core/def/follow-step.ts の SentFollowStepDef・core/mediator/follow.ts）: アノテーションが対象のアクションが、
// 送り先を持つアノテーションを足した・送り直した・送り先を変えた事に、1 件ずつ、送り先のワークルーム・アノテーション・付いている所を渡して応じる。
// 消しただけのアノテーションには応じない
import { expect, test } from "bun:test"
import { z } from "zod"
import { pagesOf } from "../../web/src/core/book"
import type { FollowedSent, SentFollowStepDef } from "../../web/src/core/def/follow-step"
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

// 応じたアノテーションごとに、送り先と付いている所を書き残す
const where = (c: FollowedSent) =>
  "page" in c.on ? `${c.on.page}/${c.on.folder ?? "-"}` : `${c.on.subject}/${c.on.record}`
const STEP: SentFollowStepDef = {
  watches: { sentAnnotations: true },
  writes: [LOG as never],
  follow: c => ({
    records: [
      {
        subject: LOG as never,
        id: c.annotation.id,
        record: { id: c.annotation.id, label: `${c.workroom} ${c.annotation.annotation} ${where(c)}` } as never,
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
  store.state.setState({ records: { ...store.state.getState().records, [LOG]: {} } })
  expect(store.actions.perform("@matomezu/base:note-remove", { note }, { page }).ok).toBe(true)
  expect(logs()).toEqual([])
})
