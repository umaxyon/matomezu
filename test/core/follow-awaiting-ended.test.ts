// 待たなくなったアノテーションを見るフォローステップ（core/def/follow-step.ts の AwaitingEndedFollowStepDef・core/mediator/follow.ts）: アノテーションが対象のアクションが、
// 送り先の AI の応えを待つアノテーションを読んだ・消した事に、1 件ずつ、待っていた送り先・前と後・付いている所を渡して応じる。読まれた物を消しても応じない
import { expect, test } from "bun:test"
import { z } from "zod"
import { pagesOf } from "../../web/src/core/book"
import type { AwaitingEndedFollowStepDef, FollowedAwaitingEnded } from "../../web/src/core/def/follow-step"
import type { SubjectDef } from "../../web/src/core/def/subject"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { defineBuiltin } from "../../web/src/store/plugin"
import { createMatomezuInstance } from "../../web/src/store/store"
import { SAMPLE_BOOKS } from "../sample-books"
import { joinedWorkroom, sequence, showFirstBook } from "../support"

const LOG = "@ex/ended:log"

const LOG_SUBJECT = {
  id: LOG,
  title: "@matomezu/base:Language",
  aiDescription: "log",
  record: z.strictObject({ id: z.string().min(1), label: z.string() }),
} as unknown as SubjectDef

// 応じたアノテーションごとに、送り先と、後が残っているか（kept）消えたか（removed）と、付いている所を書き残す
const where = (c: FollowedAwaitingEnded) =>
  "page" in c.on
    ? `${c.on.page}/${c.on.folder ?? "-"}`
    : "book" in c.on
      ? `book/${c.on.book}`
      : `${c.on.subject}/${c.on.record}`
const STEP: AwaitingEndedFollowStepDef = {
  watches: { awaitingEnded: true },
  writes: [LOG as never],
  follow: c => ({
    records: [
      {
        subject: LOG as never,
        id: c.before.id,
        record: {
          id: c.before.id,
          label: `${c.workroom} ${c.before.annotation} ${c.after === "removed" ? "removed" : "kept"} ${where(c)}`,
        } as never,
      },
    ],
  }),
}

function ready() {
  const store = createMatomezuInstance({
    plugins: [...BUILTIN, defineBuiltin({ id: "@ex/ended", subjects: [LOG_SUBJECT], followSteps: [STEP] } as never)],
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
  const note = () => {
    const done = store.actions.perform(
      "@matomezu/base:note-add",
      { workroom: room, anchors: [item], text: "見て", removeOnRead: false },
      { page },
    )
    return done.ok ? (done.result as { note: string }).note : ""
  }
  return { store, page, item, room, logs, note }
}

test("伝言を読むと、残った後を渡して応じる。送っただけでは応じない", () => {
  const { store, page, room, logs, note } = ready()
  const id = note()
  expect(logs()).toEqual([])
  expect(store.actions.perform("@matomezu/base:note-read", { note: id }, { page }).ok).toBe(true)
  expect(logs()).toEqual([`${room} @matomezu/base:note kept ${page}/b1`])
})

test("読まれる前のマークを消すと、消えたとして応じる。読まれた物を消しても応じない", () => {
  const { store, page, item, room, logs, note } = ready()
  const done = store.actions.perform("@matomezu/base:mark-add", { workroom: room, anchors: [item] }, { page })
  const mark = done.ok ? (done.result as { mark: string }).mark : ""
  expect(store.actions.perform("@matomezu/base:mark-remove", { mark }, { page }).ok).toBe(true)
  expect(logs()).toEqual([`${room} @matomezu/base:mark removed ${page}/b1`])
  const id = note()
  expect(store.actions.perform("@matomezu/base:note-read", { note: id }, { page }).ok).toBe(true)
  const before = logs()
  expect(store.actions.perform("@matomezu/base:note-remove", { note: id }, { page }).ok).toBe(true)
  expect(logs()).toEqual(before)
})

test("付けた物を消して、待っていた伝言が消えても応じる（ページが対象のアクション）", () => {
  const { store, page, item, room, logs, note } = ready()
  note()
  expect(store.actions.perform("@matomezu/paper:item-remove", { items: [item] }, { page }).ok).toBe(true)
  expect(logs()).toEqual([`${room} @matomezu/base:note removed ${page}/b1`])
})
