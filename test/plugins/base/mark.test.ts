// マーク（base のアノテーションの種類）: 文の無い印。送り先のワークルームを持ち、付けるのは利用者だけで、1 つの物に 1 つ。読まれるまで AI の応えを待ち、利用者と送り先の AI が外せる

import { expect, test } from "bun:test"
import { type Annotation, annotationsForAi } from "../../../web/src/core/annotation"
import { pagesOf } from "../../../web/src/core/book"
import { NO_CONTROL_CENTER } from "../../../web/src/core/def/action"
import { performIn } from "../../../web/src/core/perform-world"
import type { Book } from "../../../web/src/core/schema/book"
import { NOTE_STAND } from "../../../web/src/plugins/base/note"
import { NEW_NOTE } from "../../../web/src/plugins/base/note/panel-id"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { CORE_CATALOG, joinedWorkroom, newStore } from "../../support"

type Drawing = Book
const ON = { page: "p1" }

// 見本のブック b1 の最初のページに箱を 2 つ置き、AI の参加したワークルームを 1 つ作った store
function ready() {
  const store = newStore()
  store.actions.resizeStage("s1", { w: 1400, h: 1000 })
  const page = pagesOf(store.state.getState().books.b1 as Drawing)[0]!.id
  const place = (x: number) =>
    store.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/box:shape-nest-box", at: { x, y: 40 } },
      { page },
    )
  const [a, b] = [place(40), place(400)].map(done => (done.ok ? (done.result as { item: string }).item : "")) as [
    string,
    string,
  ]
  const marks = (): readonly Annotation[] => store.state.getState().annotations.p1 ?? []
  const add = (anchors: string[], workroom: string) =>
    (store.actions.perform as (id: string, args: unknown, on: typeof ON) => { ok: boolean; result?: unknown })(
      "@matomezu/base:mark-add",
      { workroom, anchors },
      ON,
    )
  return { store, a, b, marks, add, room: joinedWorkroom(store) }
}

test("マークを付けると、送り先のワークルームを持ち、id を返す。無いワークルームには送れない", () => {
  const { a, marks, add, room } = ready()
  const done = add([a], room)
  expect(done).toMatchObject({ ok: true, result: { mark: expect.any(String) } })
  expect(marks()).toEqual([
    {
      id: done.ok ? (done.result as { mark: string }).mark : "",
      annotation: "@matomezu/base:mark",
      anchors: [a],
      props: { workroom: room, addedAt: expect.any(String) },
    },
  ])
  expect(add([a], "nowhere").ok).toBe(false)
})

test("1 つの物にマークは 1 つ: 付けると、その物のほかのマークは外れ、付く物が無くなったマークは消える", () => {
  const { store, a, b, marks, add, room } = ready()
  const other = joinedWorkroom(store, "X")
  add([a, b], room)
  add([a], other)
  expect(marks()).toMatchObject([
    { props: { workroom: room }, anchors: [b] },
    { props: { workroom: other }, anchors: [a] },
  ])
  add([b], other)
  expect(marks()).toMatchObject([
    { props: { workroom: other }, anchors: [a] },
    { props: { workroom: other }, anchors: [b] },
  ])
  expect(marks()).toHaveLength(2)
})

test("AI はマークを付けられないが、送り先のワークルームの AI は読んだ印を付けて外せる（ほかの AI は断る）。読まれるまで AI の応えを待つ", () => {
  const { store, a, marks, add, room } = ready()
  add([a], room)
  const id = marks()[0]!.id
  const s = store.state.getState()
  const book = s.books.b1!
  expect(annotationsForAi(CORE_CATALOG, pagesOf(book)[0]!, marks()).map(m => m.awaits)).toEqual([true])
  let world = {
    pages: s.pages,
    folders: s.folders,
    settings: s.settings,
    annotations: s.annotations,
    participants: [],
    records: {},
    counters: {},
  }
  const ctx = {
    catalog: CORE_CATALOG,
    controlCenter: NO_CONTROL_CENTER,
    lang: "en" as const,
    newId: () => "n",
    now: "t",
    today: "2026-01-01",
  }
  const as = (workroom: string) => (action: string, args: unknown) => {
    const done = performIn(world, action, args, ON, { ...ctx, actor: { kind: "ai", workroom: { id: workroom } } })
    if (done.ok && done.annotations) world = { ...world, annotations: { ...world.annotations, ...done.annotations } }
    return done
  }
  const ai = as(room)
  expect(ai("@matomezu/base:mark-add", { workroom: room, anchors: [a] })).toEqual({ ok: false, reason: "not-allowed" })
  expect(as("other")("@matomezu/base:mark-read", { mark: id }).ok).toBe(false)
  expect(as("other")("@matomezu/base:mark-remove", { mark: id }).ok).toBe(false)
  expect(ai("@matomezu/base:mark-read", { mark: id }).ok).toBe(true)
  expect(annotationsForAi(CORE_CATALOG, pagesOf(book)[0]!, world.annotations.p1 ?? []).map(m => m.awaits)).toEqual([
    false,
  ])
  expect(ai("@matomezu/base:mark-read", { mark: id }).ok).toBe(false)
  expect(ai("@matomezu/base:mark-remove", { mark: id }).ok).toBe(true)
  expect(world.annotations.p1).toEqual([])
})

test("右クリックの「AIに伝える」は、ステージのプラグイン状態に、新しく書く伝言のスタンドを置く。選んでいる物の 1 つを押すと、選んでいる物の全部に付ける（押した物を最後に）", () => {
  const { store, a, b } = ready()
  const stand = () => pluginValueOf(store.state.getState().pluginValues, "s1", NOTE_STAND)
  expect(store.actions.command("s1", "@matomezu/base:tell-ai", a)).toBe(true)
  expect(stand()).toEqual({ page: "p1", note: NEW_NOTE, anchors: [a], workroom: "", text: "" })
  store.actions.select("s1", [b, a])
  store.actions.command("s1", "@matomezu/base:tell-ai", a)
  expect(stand()).toMatchObject({ anchors: [b, a] })
  store.actions.command("s1", "@matomezu/base:tell-ai", b)
  expect(stand()).toMatchObject({ anchors: [a, b] })
  store.actions.select("s1", [b])
  store.actions.command("s1", "@matomezu/base:tell-ai", a)
  expect(stand()).toMatchObject({ anchors: [a] })
})

test("参加中の AI がいなければ、「AIに伝える」は押せず、伝言もマークも付けられない", () => {
  const store = newStore()
  store.actions.resizeStage("s1", { w: 1400, h: 1000 })
  const page = pagesOf(store.state.getState().books.b1 as Drawing)[0]!.id
  const placed = store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 40, y: 40 } },
    { page },
  )
  const a = placed.ok ? (placed.result as { item: string }).item : ""
  expect(store.actions.command("s1", "@matomezu/base:tell-ai", a)).toBe(false)
  const perform = store.actions.perform as (id: string, args: unknown, on: typeof ON) => { ok: boolean }
  expect(perform("@matomezu/base:mark-add", { workroom: "w", anchors: [a] }, ON).ok).toBe(false)
  expect(perform("@matomezu/base:note-add", { workroom: "w", anchors: [a], text: "x" }, ON).ok).toBe(false)
})
