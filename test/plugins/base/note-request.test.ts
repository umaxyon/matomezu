// 依頼アクションを添えた伝言: タスクボードのチケット追加のボタンが、プロジェクトに付ける新しく書く伝言のスタンドを ticket-add を添えて開き、
// 利用者が選んだ引数だけを添えて付ける。note-add は、AI が行えないアクション・知らないアクション・形に合わない引数を断る
import { expect, test } from "bun:test"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import { NOTE, NOTE_STAND } from "../../../web/src/plugins/base/note"
import { projectNoteRequests } from "../../../web/src/plugins/taskboard/project/note-requests"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { joinedWorkroom, newStore } from "../../support"

const PROJECT = "@matomezu/taskboard:project"
const TICKET_ADD = "@matomezu/taskboard:ticket-add"

function ready() {
  const store = newStore()
  const room = joinedWorkroom(store)
  const perform = store.actions.perform as unknown as (
    id: string,
    args: unknown,
    on?: unknown,
  ) => { ok: boolean; result: Record<string, unknown>; declined?: string }
  const added = perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result
  const project = added.project as string
  const lanes = added.lanes as { id: string; name: string }[]
  const tags = added.tags as { id: string; name: string }[]
  // 道具を使うスクリーン（チケットスクリーン）で開く
  const ticket = perform(TICKET_ADD, { project, name: "widget", lane: "unsorted" }).result.ticket as string
  store.actions.openScreen("@matomezu/taskboard:ticket-screen" as never, { ticket } as never)
  const screen =
    store.state.getState().window.screens.find(s => s.def === "@matomezu/taskboard:ticket-screen")?.id ?? ""
  store.actions.makeScreenCurrent(screen)
  const command = store.actions.command as unknown as (at: string, id: string, ...args: unknown[]) => boolean
  const stand = () => pluginValueOf(store.state.getState().pluginValues, screen, NOTE_STAND)
  const notes = () => store.state.getState().recordAnnotations[PROJECT]?.[project] ?? []
  return { store, room, perform, project, lanes, tags, screen, command, stand, notes }
}

test("依頼アクションを添えてスタンドを開き、選んだ引数だけを添えて付ける（吹き出しは出さない）", () => {
  const { store, room, project, lanes, screen, command, stand, notes } = ready()
  const record = { subject: PROJECT, id: project }
  const request = { action: TICKET_ADD, args: { project } }
  expect(command(screen, "@matomezu/base:tell-ai", { anchors: [project], record, request })).toBe(true)
  expect(stand()).toMatchObject({ on: { subject: PROJECT, record: project }, anchors: [project], request })
  const lane = lanes[0]?.id ?? ""
  store.setPluginState(NOTE_STAND.id, screen, {
    ...(stand() as object),
    workroom: room,
    text: "ログインの画面を直す",
    request: { action: TICKET_ADD, args: { project, lane } },
  } as never)
  expect(command(screen, "@matomezu/base:note-send")).toBe(true)
  expect(notes()[0]?.props).toMatchObject({
    workroom: room,
    bubble: false,
    request: { action: TICKET_ADD, args: { project, lane } },
  })
  expect(stand() ?? NO_STATE).toBe(NO_STATE)
  // AI への知らせの行の頭に、依頼アクションを置く
  expect(NOTE.aiBrief?.(notes()[0]?.props as never, {} as never)).toBe(
    `[asks ${TICKET_ADD} ${JSON.stringify({ project, lane })}] ログインの画面を直す`,
  )
})

test("note-add は、AI が行えないアクション・知らないアクション・形に合わない引数を添えた伝言を断る。添えなければ今までどおり", () => {
  const { room, perform, project } = ready()
  const on = { subject: PROJECT, record: project }
  const add = (request?: unknown) =>
    perform(
      "@matomezu/base:note-add",
      { workroom: room, anchors: [project], text: "作って", removeOnRead: true, ...(request ? { request } : {}) },
      on,
    ).ok
  expect(add({ action: "@matomezu/base:note-add", args: {} })).toBe(false) // userOnly
  expect(add({ action: "@matomezu/taskboard:no-such", args: {} })).toBe(false)
  expect(add({ action: TICKET_ADD, args: { project, priority: "no-such-priority" } })).toBe(false)
  expect(add({ action: TICKET_ADD, args: { project } })).toBe(true)
  expect(add()).toBe(true)
})

test("プロジェクトの依頼アクションの選べる引数: レーンは完了のレーンを除き未分類を含む、タグは有効な物だけ、ストーリーは閉じていない物。閉じたプロジェクトには無い", () => {
  const project = {
    id: "p",
    closed: false,
    storyPrefix: "S",
    doneLane: "done",
    lanes: [
      { kind: "lane" as const, id: "todo", name: "To do" },
      { kind: "unsorted" as const },
      { kind: "lane" as const, id: "done", name: "Done" },
    ],
    tags: [
      { id: "task", name: "task", enabled: true },
      { id: "old", name: "old", enabled: false },
    ],
  }
  const stories = [
    { id: "s2", number: 2, name: "B" },
    { id: "s1", number: 1, name: "A" },
    { id: "s3", number: 3, name: "C", closed: true },
  ]
  const read = { find: () => stories }
  const [offer] = projectNoteRequests(project, read)
  expect(offer?.action).toBe(TICKET_ADD)
  const values = Object.fromEntries((offer?.choices ?? []).map(c => [c.arg, c.options.map(o => o.value)]))
  expect(values).toEqual({ lane: ["todo", "unsorted"], story: ["s1", "s2"], tags: ["task"] })
  expect(projectNoteRequests({ ...project, closed: true }, read)).toEqual([])
})
