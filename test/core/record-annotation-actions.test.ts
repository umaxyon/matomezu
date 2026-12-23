// レコードのアノテーションに行うアクション: on に record と subject を書き、種類の対象の定義が答える物にだけ付き、ロック・閉じたプロジェクトでも付けられる
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import type { Annotation } from "../../web/src/core/annotation"
import { type BulkAction, bulkActionOf, performBulk } from "../../web/src/core/bulk"
import { performIn, type World } from "../../web/src/core/perform-world"
import { recordAnnotationsIn } from "../../web/src/core/record-annotation"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { worldOf } from "../../web/src/store/world"
import { CORE_CATALOG, joinedWorkroom, newStore } from "../support"

const ADD = "@matomezu/base:note-add"
const TICKET = "@matomezu/taskboard:ticket"
const PROJECT = "@matomezu/taskboard:project"
const ctx = { catalog: CORE_CATALOG, controlCenter: BUILTIN_CONTROL_CENTER as never, lang: "en" as const, actor: USER }
const one = { newId: () => `n${Math.random()}`, now: "2026-12-03T00:00:00.000Z", today: "2026-12-03" }

function ready() {
  const store = newStore()
  const room = joinedWorkroom(store)
  const perform = store.actions.perform as unknown as (
    id: string,
    args: unknown,
    on?: unknown,
  ) => { ok: boolean; result: Record<string, string> }
  const project = perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result.project as string
  const ticket = perform("@matomezu/taskboard:ticket-add", { project, name: "widget", lane: "unsorted" }).result
    .ticket as string
  const worldWith = (notes: Readonly<Record<string, Readonly<Record<string, readonly Annotation[]>>>> = {}): World => {
    const s = store.state.getState()
    return {
      pages: {},
      folders: {},
      settings: s.settings,
      annotations: {},
      records: s.records,
      counters: s.counters,
      recordAnnotations: recordAnnotationsIn(notes),
    }
  }
  return { store, perform, room, project, ticket, worldWith }
}

test("チケットそれ自身に伝言を付けると、そのチケットの並びの置き換えを返す", () => {
  const { room, ticket, worldWith } = ready()
  const done = performIn(
    worldWith(),
    ADD,
    { workroom: room, anchors: [ticket], text: "見て", removeOnRead: false },
    { record: ticket, subject: TICKET },
    { ...ctx, ...one },
  )
  if (!done.ok) throw new Error(JSON.stringify(done))
  expect(done.recordAnnotations).toEqual([
    {
      subject: TICKET,
      id: ticket,
      annotations: [
        {
          id: expect.any(String),
          annotation: "@matomezu/base:note",
          anchors: [ticket],
          props: expect.objectContaining({ workroom: room, text: "見て" }),
        },
      ],
    },
  ])
})

test("答えない id・スパン・種類を書かない record・受けない種類・アノテーションでないアクションの subject は断る", () => {
  const { room, ticket, worldWith } = ready()
  const add = (anchors: unknown, on: unknown) =>
    performIn(worldWith(), ADD, { workroom: room, anchors, text: "x" }, on as never, { ...ctx, ...one }).ok
  expect(add(["nothing"], { record: ticket, subject: TICKET })).toBe(false)
  expect(add([{ field: "name", from: 0, to: 1 }], { record: ticket, subject: TICKET })).toBe(false)
  expect(add([ticket], { record: ticket })).toBe(false)
  expect(add([ticket], { record: ticket, subject: "@matomezu/base:workroom" })).toBe(false)
  expect(add([ticket], { record: "nothing", subject: TICKET })).toBe(false)
  const update = performIn(
    worldWith(),
    "@matomezu/taskboard:ticket-update",
    { name: "x" },
    { record: ticket, subject: TICKET },
    { ...ctx, ...one },
  )
  expect(update.ok).toBe(false)
})

test("プロジェクトにはレーンとプロジェクトそれ自身に付き、閉じたプロジェクトにも付けられる。ほかの id には付かない", () => {
  const { perform, room, project, worldWith, store } = ready()
  const held = store.state.getState().records[PROJECT]?.[project] as
    | { lanes: readonly { kind: string; id: string }[] }
    | undefined
  const lane = held?.lanes.find(l => l.kind === "lane")?.id ?? ""
  expect(perform("@matomezu/taskboard:project-close", {}, { record: project }).ok).toBe(true)
  const on = { record: project, subject: PROJECT }
  const add = (anchors: unknown) =>
    performIn(worldWith(), ADD, { workroom: room, anchors, text: "x", removeOnRead: false }, on, { ...ctx, ...one }).ok
  expect(add([lane])).toBe(true)
  expect(add([project])).toBe(true)
  expect(add(["no-such-lane"])).toBe(false)
})

test("ワークルームが無いか空室なら、レコードにも付けられない。参加中の AI がいるワークルームになら付けられる", () => {
  const store = newStore()
  const perform = store.actions.perform as unknown as (id: string, args: unknown) => { result: Record<string, string> }
  const project = perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result.project as string
  const ticket = perform("@matomezu/taskboard:ticket-add", { project, name: "w", lane: "unsorted" }).result
    .ticket as string
  const add = (workroom: string) => {
    const s = store.state.getState()
    const world: World = {
      pages: {},
      folders: {},
      settings: s.settings,
      annotations: {},
      records: s.records,
      counters: s.counters,
    }
    return performIn(
      world,
      ADD,
      { workroom, anchors: [ticket], text: "x", removeOnRead: false },
      { record: ticket, subject: TICKET },
      { ...ctx, ...one },
    )
  }
  expect(add("nowhere")).toMatchObject({ ok: false, reason: "denied" })
  const vacant = perform("@matomezu/base:workroom-add", { name: "A", bird: "@matomezu/base:bird-kind-inko" }).result
    .workroom as string
  expect(add(vacant)).toMatchObject({ ok: false, reason: "denied", permission: "@matomezu/base:recipient-present" })
  expect(add(joinedWorkroom(store, "B"))).toMatchObject({ ok: true })
})

test("ワークルームが消えると、そこへ送ったレコードの伝言も同じ書き込みで消える", () => {
  const { perform, room, ticket, worldWith } = ready()
  const empty = perform("@matomezu/base:workroom-add", { name: "空き", bird: "@matomezu/base:bird-kind-inko" }).result
    .workroom as string
  const note = (id: string, workroom: string): Annotation => ({
    id,
    annotation: "@matomezu/base:note",
    anchors: [ticket],
    props: { workroom, text: "x", bubble: true, addedAt: one.now, removeOnRead: false },
  })
  const notes = { [TICKET]: { [ticket]: [note("a", empty), note("b", room)] } }
  const world = {
    ...worldWith(notes),
    allRecordAnnotations: () => [{ subject: TICKET, id: ticket, annotations: notes[TICKET][ticket] ?? [] }],
  }
  const done = performIn(world, "@matomezu/base:workroom-remove", {}, { record: empty }, { ...ctx, ...one })
  if (!done.ok) throw new Error(JSON.stringify(done))
  expect(done.recordAnnotations).toEqual([{ subject: TICKET, id: ticket, annotations: [note("b", room)] }])
})

test("バルクの前のアクションがページを変えても、レコードの伝言を付け足しても、消えたワークルームへ送ったレコードの伝言は消える", () => {
  const { perform, store, room, ticket, worldWith } = ready()
  const empty = perform("@matomezu/base:workroom-add", { name: "空き", bird: "@matomezu/base:bird-kind-inko" }).result
    .workroom as string
  const note = (id: string, workroom: string): Annotation => ({
    id,
    annotation: "@matomezu/base:note",
    anchors: [ticket],
    props: { workroom, text: "x", bubble: true, addedAt: one.now, removeOnRead: false },
  })
  const notes = { [TICKET]: { [ticket]: [note("a", empty)] } }
  const { pages, folders } = store.state.getState()
  const world: World = {
    ...worldWith(notes),
    pages,
    folders,
    allRecordAnnotations: () => [{ subject: TICKET, id: ticket, annotations: notes[TICKET][ticket] ?? [] }],
  }
  const step = (action: string, args: unknown, on: BulkAction["on"]) => ({
    action,
    args,
    ...one,
    ...(on ? { on } : {}),
  })
  const done = performBulk(
    world,
    [
      step("@matomezu/base:page-update", { title: "改め" }, { page: "p1" }),
      step(
        ADD,
        { workroom: room, anchors: [ticket], text: "見て", removeOnRead: false },
        { record: ticket, subject: TICKET },
      ),
      step("@matomezu/base:workroom-remove", {}, { record: empty }),
    ],
    ctx,
  )
  if (!done.ok) throw new Error(JSON.stringify(done))
  expect(done.recordAnnotations?.map(c => c.annotations.map(a => (a.props as { workroom: string }).workroom))).toEqual([
    [room],
  ])
})

test("画面で伝言を付けると、ストアのレコードのアノテーションに入り、常駐から受けた並びで入れ替わる", () => {
  const { store, room, ticket } = ready()
  const perform = store.actions.perform as unknown as (id: string, args: unknown, on?: unknown) => { ok: boolean }
  expect(
    perform(
      ADD,
      { workroom: room, anchors: [ticket], text: "見て", removeOnRead: false },
      { record: ticket, subject: TICKET },
    ).ok,
  ).toBe(true)
  expect(store.state.getState().recordAnnotations[TICKET]?.[ticket]?.length).toBe(1)
  const s = store.state.getState()
  store.receive(
    {
      pages: Object.values(s.pages),
      folders: Object.values(s.folders),
      settings: s.settings,
      records: s.records,
      recordAnnotations: [],
    } as never,
    [],
  )
  expect(store.state.getState().recordAnnotations).toEqual({})
})

test("レーンを外すと、そのレーンの伝言も外れる", () => {
  const { store, room, project } = ready()
  const perform = store.actions.perform as unknown as (id: string, args: unknown, on?: unknown) => { ok: boolean }
  const held = store.state.getState().records[PROJECT]?.[project] as
    | { lanes: { kind: string; id?: string }[] }
    | undefined
  const all = held?.lanes ?? []
  const first = all.find(l => l.kind === "lane")?.id ?? ""
  expect(
    perform(
      ADD,
      { workroom: room, anchors: [first], text: "x", removeOnRead: false },
      { record: project, subject: PROJECT },
    ).ok,
  ).toBe(true)
  expect(store.state.getState().recordAnnotations[PROJECT]?.[project]?.length).toBe(1)
  // 最初のレーンだけを外す（ほかの行は、そのまま渡す）
  const kept = all.filter(l => l.id !== first)
  const updated = perform("@matomezu/taskboard:project-update", { lanes: kept }, { record: project })
  expect(updated).toMatchObject({ ok: true })
  expect(store.state.getState().recordAnnotations[PROJECT]?.[project]).toBeUndefined()
})

test("同じバルクで伝言を付けてからチケットを消すと、伝言は残らない", () => {
  const { store, room, ticket } = ready()
  const done = performBulk(
    worldOf(store.state.getState()),
    [
      bulkActionOf(
        {
          action: ADD,
          args: { workroom: room, anchors: [ticket], text: "x", removeOnRead: false },
          on: { record: ticket, subject: TICKET },
          ids: [],
        },
        () => "n1",
        one.now,
      ),
      // 消せるのは完了の物だけ
      bulkActionOf(
        { action: "@matomezu/taskboard:ticket-complete", args: {}, on: { record: ticket }, ids: [] },
        () => "n3",
        one.now,
      ),
      bulkActionOf(
        { action: "@matomezu/taskboard:ticket-remove", args: {}, on: { record: ticket }, ids: [] },
        () => "n2",
        one.now,
      ),
    ],
    { ...ctx },
  )
  if (!done.ok) throw new Error(JSON.stringify(done))
  expect(done.recordAnnotations).toEqual([{ subject: TICKET, id: ticket, annotations: [] }])
})

test("同じバルクで空室に参加者を入れてから伝言を付けると、付けられる（keepsRecipient の確かめは行った時点の参加者で見る）", () => {
  const { store, ticket } = ready()
  const perform = store.actions.perform as unknown as (id: string, args: unknown) => { result: Record<string, string> }
  const vacant = perform("@matomezu/base:workroom-add", { name: "空き", bird: "@matomezu/base:bird-kind-inko" }).result
    .workroom!
  const who = perform("@matomezu/base:participant-request", {
    ai: "claude",
    model: "opus",
    env: "wsl",
    sessionName: "s",
    link: "link-s",
  }).result.participant!
  const add = bulkActionOf(
    {
      action: ADD,
      args: { workroom: vacant, anchors: [ticket], text: "x", removeOnRead: false },
      on: { record: ticket, subject: TICKET },
      ids: [],
    },
    () => "n1",
    one.now,
  )
  const world = worldOf(store.state.getState())
  expect(performBulk(world, [add], { ...ctx })).toMatchObject({ ok: false, reason: "denied" })
  const accept = bulkActionOf(
    { action: "@matomezu/base:participant-accept", args: { workroom: vacant }, on: { record: who }, ids: [] },
    () => "n2",
    one.now,
  )
  expect(performBulk(world, [accept, add], { ...ctx })).toMatchObject({ ok: true })
})
