// レコードのアノテーション（対象の定義の annotations）: レコードが変わって答える id が無くなると、その id を結び付く物から外し、レコードが消えると全部消す（同じ書き込みで）
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import type { Annotation } from "../../web/src/core/annotation"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { performIn, type World } from "../../web/src/core/perform-world"
import { pruneRecord, recordAnnotationsIn } from "../../web/src/core/record-annotation"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { WORKROOM } from "../../web/src/plugins/base/participant/workroom"
import { CORE_CATALOG, newStore } from "../support"

const NOTE = "@matomezu/base:note"
const note = (id: string, anchors: readonly string[]): Annotation =>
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
    { name: "A", bird: "inko" },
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
  expect(pruneRecord(list, new Set(["r"]))).toBe(list)
  expect(pruneRecord(list, new Set())).toEqual([])
})
