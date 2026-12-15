// レコードのアノテーション（対象の定義の annotations）: レコードが変わって答える id が無くなると、その id を結び付く物から外し、レコードが消えると全部消す（同じ書き込みで）
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import { type Anchor, type Annotation, type BirdRange, NO_CONTENT } from "../../web/src/core/annotation"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { performIn, type World } from "../../web/src/core/perform-world"
import {
  pruneRecord,
  recordAnnotationsForAi,
  recordAnnotationsIn,
  recordAnnotationsSettle,
} from "../../web/src/core/record-annotation"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { WORKROOM } from "../../web/src/plugins/base/participant/workroom"
import { CORE_CATALOG, newStore } from "../support"

const NOTE = "@matomezu/base:note"
const note = (id: string, anchors: readonly Anchor[]): Annotation =>
  ({ id, annotation: NOTE, anchors, props: {} }) as unknown as Annotation

// ワークルームのレコードに、それ自身と、名前が A のときだけ在る中の物（`${id}:a`）を結び付けられるようにした機能台帳
const catalog: CoreCatalog = {
  ...CORE_CATALOG,
  subjects: new Map([
    ...CORE_CATALOG.subjects,
    [
      WORKROOM.id,
      {
        ...WORKROOM,
        annotations: { anchors: (r: { id: string; name: string }) => (r.name === "A" ? [r.id, `${r.id}:a`] : [r.id]) },
      },
    ],
  ]) as never,
}
const ctx = { catalog, controlCenter: BUILTIN_CONTROL_CENTER as never, lang: "en" as const, actor: USER }
const one = { newId: () => `n${Math.random()}`, now: "2026-12-03T00:00:00.000Z", today: "2026-12-03" }

function ready() {
  const store = newStore()
  const room = (store.actions.perform as unknown as (id: string, args: unknown) => { result: { workroom: string } })(
    "@matomezu/base:workroom-add",
    { name: "A", bird: "@matomezu/base:bird-kind-inko" },
  ).result.workroom
  const s = store.state.getState()
  const notes = [note("n1", [room]), note("n2", [`${room}:a`]), note("n3", [room, `${room}:a`])]
  const world: World = {
    pages: {},
    folders: {},
    settings: s.settings,
    annotations: {},
    records: s.records,
    counters: s.counters,
    recordAnnotations: recordAnnotationsIn({ [WORKROOM.id]: { [room]: notes } }),
  }
  return { room, world }
}

test("中の物の id が答えから消えると、その id だけを外し、結び付く物が無くなった物を消す", () => {
  const { room, world } = ready()
  const done = performIn(world, "@matomezu/base:workroom-update", { name: "B" }, { record: room }, { ...ctx, ...one })
  expect(done.ok).toBe(true)
  if (!done.ok) return
  expect(done.recordAnnotations).toEqual([
    { subject: WORKROOM.id, id: room, annotations: [note("n1", [room]), note("n3", [room])] },
  ])
})

test("答える id が変わらなければ、レコードのアノテーションを変えない", () => {
  const { room, world } = ready()
  const done = performIn(world, "@matomezu/base:workroom-update", { name: "A" }, { record: room }, { ...ctx, ...one })
  expect(done.ok).toBe(true)
  if (done.ok) expect(done.recordAnnotations).toBeUndefined()
})

test("レコードが消えると、そのレコードのアノテーションを全部消す", () => {
  const { room, world } = ready()
  const done = performIn(world, "@matomezu/base:workroom-remove", {}, { record: room }, { ...ctx, ...one })
  expect(done.ok).toBe(true)
  if (done.ok) expect(done.recordAnnotations).toEqual([{ subject: WORKROOM.id, id: room, annotations: [] }])
})

test("pruneRecord は、変わらなければ同じ並びを返す", () => {
  const list = [note("n1", ["r"])]
  expect(pruneRecord(list, x => x === "r")).toBe(list)
  expect(pruneRecord(list, () => false)).toEqual([])
})

// 鳥レンジ: 対象の定義が annotations.ranges を書いた種類のレコードにだけ結び付く
const RANGE: BirdRange = { regions: ["@matomezu/base:dialog-content"], x: 0, y: 0, w: 0.5, h: 0.5, content: NO_CONTENT }
const withRanges = (ranges: boolean): CoreCatalog => {
  const def = catalog.subjects.get(WORKROOM.id)!
  const annotations = { ...def.annotations!, ...(ranges ? { ranges: true as const } : {}) }
  return { ...catalog, subjects: new Map([...catalog.subjects, [WORKROOM.id, { ...def, annotations }]]) } as never
}

test("鳥レンジは、受ける種類のレコードには付けられ、受けない種類には付けられない", () => {
  const { room, world } = ready()
  const record = world.records[WORKROOM.id]?.[room]
  const ranged = {
    ...note("r1", [RANGE]),
    props: { workroom: "w", removeOnRead: false, text: "x", bubble: true, addedAt: "t" },
  }
  expect(record).toBeDefined()
  expect(recordAnnotationsSettle(withRanges(true), WORKROOM.id, record, [], [ranged])).toBe(true)
  expect(recordAnnotationsSettle(withRanges(false), WORKROOM.id, record, [], [ranged])).toBe(false)
  // AI には、決まりを守る物として見せる
  const ai = recordAnnotationsForAi(withRanges(true), { subject: WORKROOM.id, id: room }, record, [ranged])
  expect((ai.annotations[0] as { anchors: unknown }).anchors).toEqual([RANGE])
})

test("鳥レンジは、レコードが変わっても外さず、レコードが消えると外す", () => {
  const { room, world } = ready()
  const ranged = note("r1", [RANGE])
  const at = { ...world, recordAnnotations: recordAnnotationsIn({ [WORKROOM.id]: { [room]: [ranged] } }) }
  const c = { ...ctx, catalog: withRanges(true), ...one }
  const changed = performIn(at, "@matomezu/base:workroom-update", { name: "B" }, { record: room }, c)
  expect(changed.ok && changed.recordAnnotations).toBeUndefined()
  const removed = performIn(at, "@matomezu/base:workroom-remove", {}, { record: room }, c)
  expect(removed.ok && removed.recordAnnotations).toEqual([{ subject: WORKROOM.id, id: room, annotations: [] }])
})
