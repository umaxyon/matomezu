// 送り先のワークルームに結び付くアノテーション（種類の定義の recipient）: ワークルームが消えると、同じ書き込みで、そのワークルームを送り先に持つ物をどのページからも消す
import { expect, test } from "bun:test"
import { z } from "zod"
import { NO_WORKROOM, USER } from "../../web/src/core/actor"
import type { Annotation, Annotations } from "../../web/src/core/annotation"
import { performBulk } from "../../web/src/core/bulk"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { defineAnnotation } from "../../web/src/core/def/annotation"
import { strayRecipients } from "../../web/src/core/mediator"
import { performIn, type World } from "../../web/src/core/perform-world"
import { sourceOf } from "../../web/src/core/record-source"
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
const catalog: CoreCatalog = { ...CORE_CATALOG, annotations: new Map([...CORE_CATALOG.annotations, [TAG.id, TAG]]) }
const tag = (id: string, room: string): Annotation => ({ id, annotation: TAG.id, anchors: ["x"], props: { room } })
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
      bird: "inko",
    }).result.workroom
  const a = add("A")
  const b = add("B")
  const s = store.state.getState()
  // p1 は行う所が持っているページ、p2 は読み口からだけ引けるページ（読めない物のフォルダの中など）
  const held: Annotations = { p1: [tag("a1", a), tag("b1", b), tag("n1", NO_WORKROOM)] }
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

test("ワークルームを消すと、同じ書き込みで、それを送り先に持つ物を読み口のページからも消し、ほかの送り先とどの AI にもの物は残す", () => {
  const { a, b, world } = ready()
  const done = performIn(world, ROOM_REMOVE, {}, { record: a }, { ...ctx, ...one })
  expect(done.ok).toBe(true)
  if (!done.ok) return
  expect(done.annotations).toEqual({ p1: [tag("b1", b), tag("n1", NO_WORKROOM)], p2: [], p3: [tag("b3", b)] })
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
  expect(done.annotations).toEqual({ p1: [tag("n1", NO_WORKROOM)], p2: [], p3: [] })
})

test("無いワークルームを送り先にして足す・送り先を変える物は当たり、前から同じ送り先で在った物とどの AI にもの物は当たらない", () => {
  const { a, world } = ready()
  const source = sourceOf(world.records)
  const before: Annotations = { p1: [tag("old", "gone-room")] }
  const changed: Annotations = {
    p1: [tag("old", "gone-room"), tag("new", "nowhere"), tag("ok", a), tag("any", NO_WORKROOM)],
    p2: [tag("moved", "nowhere")],
  }
  expect(strayRecipients(catalog, source, before, changed)).toEqual(["new", "moved"])
})
