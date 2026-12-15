// 送り先のワークルームに結び付くアノテーション（種類の定義の recipient）: ワークルームが消えると、同じ書き込みで、そのワークルームを送り先に持つ物をどのページからも消す
import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../web/src/core/actor"
import type { Annotation, Annotations } from "../../web/src/core/annotation"
import { performBulk } from "../../web/src/core/bulk"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { defineAnnotation } from "../../web/src/core/def/annotation"
import { newlyAwaiting, newlyAwaitingOnRecords, sentAnnotations, workroomsGone } from "../../web/src/core/mediator"
import { performIn, type World } from "../../web/src/core/perform-world"
import { REMOVED } from "../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { CORE_CATALOG, newStore } from "../support"

const ROOM_ADD = "@matomezu/base:workroom-add"
const ROOM_REMOVE = "@matomezu/base:workroom-remove"
const TAG = defineAnnotation({
  id: "@ex/tag:tag",
  title: "Tag" as never,
  aiDescription: "A tag for a workroom.",
  props: z.strictObject({ room: z.string() }),
  recipient: p => p.room,
})
// 送り先を書かない種類（どの AI にも）
const FREE = defineAnnotation({
  id: "@ex/tag:free",
  title: "Free" as never,
  aiDescription: "A tag for any AI.",
  props: z.strictObject({ room: z.string() }),
})
const catalog: CoreCatalog = {
  ...CORE_CATALOG,
  annotations: new Map([...CORE_CATALOG.annotations, [TAG.id, TAG], [FREE.id, FREE]]),
}
const tag = (id: string, room: string): Annotation => ({ id, annotation: TAG.id, anchors: ["x"], props: { room } })
const free = (id: string): Annotation => ({ id, annotation: FREE.id, anchors: ["x"], props: { room: "nowhere" } })
const ctx = {
  catalog,
  controlCenter: BUILTIN_CONTROL_CENTER as never,
  lang: "en" as const,
  actor: USER,
}

function ready() {
  const store = newStore()
  const add = (name: string) =>
    (store.actions.perform as unknown as (id: string, args: unknown) => { result: { workroom: string } })(ROOM_ADD, {
      name,
      bird: "@matomezu/base:bird-kind-inko",
    }).result.workroom
  const a = add("A")
  const b = add("B")
  const s = store.state.getState()
  // p1 は行う所が持っているページ、p2 は読み口からだけ引けるページ（読めない物のフォルダの中など）
  const held: Annotations = { p1: [tag("a1", a), tag("b1", b), free("n1")] }
  const all: Annotations = { ...held, p2: [tag("a2", a)], p3: [tag("a3", a), tag("b3", b)] }
  const world: World = {
    pages: {},
    folders: {},
    settings: s.settings,
    annotations: held,
    records: s.records,
    counters: s.counters,
    allAnnotations: () => all,
  }
  return { a, b, world }
}

const one = { newId: () => `n${Math.random()}`, now: "2026-12-01T00:00:00.000Z", today: "2026-12-01" }

test("ワークルームを消すと、同じ書き込みで、それを送り先に持つ物を読み口のページからも消し、ほかの送り先と送り先を持たない種類の物は残す", () => {
  const { a, b, world } = ready()
  const done = performIn(world, ROOM_REMOVE, {}, { record: a }, { ...ctx, ...one })
  expect(done.ok).toBe(true)
  if (!done.ok) return
  expect(done.annotations).toEqual({ p1: [tag("b1", b), free("n1")], p2: [], p3: [tag("b3", b)] })
})

test("消えたワークルームは role が workrooms の種類で見分け、role を名乗らない種類のレコードが同じ id で消えても数えない", () => {
  const gone = workroomsGone(catalog, [
    { subject: "@matomezu/base:workroom", id: "r1", record: REMOVED },
    { subject: "@ex/other:thing", id: "r2", record: REMOVED },
  ])
  expect([...gone]).toEqual(["r1"])
})

test("ワークルームの消えない書き込みでは、全部のページの読み口を引かない", () => {
  const { a, world } = ready()
  let read = 0
  const done = performIn(
    {
      ...world,
      allAnnotations: () => {
        read++
        return {}
      },
    },
    "@matomezu/base:workroom-update",
    { name: "C" },
    { record: a },
    { ...ctx, ...one },
  )
  expect(done.ok).toBe(true)
  expect(read).toBe(0)
})

test("バルクの中で前のアクションが変えたページは、読み口の前の並びでなく変えた後の並びから消す", () => {
  const { a, b, world } = ready()
  const done = performBulk(
    world,
    [
      { action: ROOM_REMOVE, args: {}, on: { record: a }, ...one },
      { action: ROOM_REMOVE, args: {}, on: { record: b }, ...one },
    ],
    ctx,
  )
  expect(done.ok).toBe(true)
  if (!done.ok) return
  expect(done.annotations).toEqual({ p1: [free("n1")], p2: [], p3: [] })
})

describe("keepsRecipient の確かめに渡す物（sentAnnotations）は、送り先を持ち、足した・送り先を変えた・AI の応えを新しく待つようになった物", () => {
  const note = (props: object): Annotation => ({
    id: "n",
    annotation: "@matomezu/base:note",
    anchors: ["x"],
    props: { workroom: "w", text: "x", bubble: true, addedAt: "t", removeOnRead: false, ...props },
  })
  test.each([
    ["足した物", undefined, tag("t", "w"), true],
    ["送り先を変えた物", tag("t", "v"), tag("t", "w"), true],
    ["文を変えて送り直した伝言（readAt が外れる）", note({ readAt: "t" }), note({ text: "y" }), true],
    ["前から同じ送り先で在った物", tag("t", "w"), tag("t", "w"), false],
    ["未読のまま文を変えた伝言", note({}), note({ text: "y" }), false],
    ["既読のまま吹き出しだけ変えた伝言", note({ readAt: "t" }), note({ readAt: "t", bubble: false }), false],
    ["送り先を持たない種類の物", undefined, free("f"), false],
  ] as const)("%s", (_, was, now, sent) => {
    const before: Annotations = was ? { p: [was] } : {}
    expect(sentAnnotations(catalog, before, { p: [now] }).length > 0).toBe(sent)
  })
})

describe("起こす物（newlyAwaiting）は、送り先を持ち、前の並びでは AI の応えを待っていなかった物", () => {
  const note = (props: object): Annotation => ({
    id: "n",
    annotation: "@matomezu/base:note",
    anchors: ["x"],
    props: { workroom: "w", text: "x", bubble: true, addedAt: "t", removeOnRead: false, ...props },
  })
  const mark: Annotation = {
    id: "m",
    annotation: "@matomezu/base:mark",
    anchors: ["x"],
    props: { workroom: "w", addedAt: "t" },
  }
  test.each([
    ["新しく付けた伝言", undefined, note({}), true],
    ["文を変えて再送した伝言（readAt が外れる）", note({ readAt: "t" }), note({ text: "y" }), true],
    ["新しく付けたマーク", undefined, mark, true],
    ["吹き出しだけ変えた伝言", note({}), note({ bubble: false }), false],
    ["既読の伝言", undefined, note({ readAt: "t" }), false],
  ] as const)("%s", (_, was, now, wakes) => {
    const before: Annotations = was ? { p: [was] } : {}
    expect(newlyAwaiting(CORE_CATALOG, before, { p: [now] }).length > 0).toBe(wakes)
  })
  test("レコードに付いた物も同じに見て、付いているレコードを添える", () => {
    const before = (_: string, id: string) => (id === "t1" ? [note({})] : [])
    const changed = [
      { subject: "s", id: "t1", annotations: [note({ bubble: false })] },
      { subject: "s", id: "t2", annotations: [note({})] },
    ]
    expect(newlyAwaitingOnRecords(CORE_CATALOG, before, changed)).toEqual([
      { workroom: "w", page: "", record: { subject: "s", id: "t2" }, annotation: note({}) },
    ])
  })
})
