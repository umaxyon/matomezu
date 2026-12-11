// 道具を使うスクリーンの、レコードの伝言: 鳥ツールで押した物がレコードを名指していれば、スクリーンのスタンドに新しく書く伝言を置き、送るとそのレコードに付ける。
// 付けた伝言は、レコードを名乗って開き、書き直して再送する
import { expect, test } from "bun:test"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import { screenOfStage } from "../../../web/src/core/window"
import { NOTE_STAND } from "../../../web/src/plugins/base/note"
import { NEW_NOTE } from "../../../web/src/plugins/base/note/ids"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { joinedWorkroom, newStore, showFirstBook } from "../../support"

const TICKET = "@matomezu/taskboard:ticket"

function ready() {
  const store = newStore()
  const room = joinedWorkroom(store)
  const perform = store.actions.perform as unknown as (
    id: string,
    args: unknown,
  ) => { ok: boolean; result: Record<string, string> }
  const project = perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result.project as string
  const ticket = perform("@matomezu/taskboard:ticket-add", { project, name: "widget", lane: "unsorted" }).result
    .ticket as string
  store.actions.openScreen("@matomezu/taskboard:ticket-screen" as never, { ticket } as never)
  const screen =
    store.state.getState().window.screens.find(s => s.def === "@matomezu/taskboard:ticket-screen")?.id ?? ""
  store.actions.makeScreenCurrent(screen)
  const command = store.actions.command as unknown as (at: string, id: string, ...args: unknown[]) => boolean
  const stand = () => pluginValueOf(store.state.getState().pluginValues, screen, NOTE_STAND)
  const notes = () => store.state.getState().recordAnnotations[TICKET]?.[ticket] ?? []
  return { store, room, ticket, screen, command, stand, notes }
}

test("スクリーンで、レコードを名指した物に付けるスタンドを置き、送るとそのレコードに伝言を付ける。名指さない物には置かない", () => {
  const { store, room, ticket, screen, command, stand, notes } = ready()
  expect(command(screen, "@matomezu/base:tell-ai", ticket)).toBe(false)
  expect(stand()).toBeUndefined()
  const record = { subject: TICKET, id: ticket }
  expect(command(screen, "@matomezu/base:tell-ai", { anchors: [ticket], record })).toBe(true)
  expect(stand()).toEqual({
    on: { subject: TICKET, record: ticket },
    note: NEW_NOTE,
    anchors: [ticket],
    texts: {},
    workroom: "",
    text: "",
    removeOnRead: true,
  })
  store.setPluginState(NOTE_STAND.id, screen, { ...(stand() as object), workroom: room, text: "見て" } as never)
  expect(command(screen, "@matomezu/base:note-send")).toBe(true)
  expect(notes()).toHaveLength(1)
  expect(notes()[0]?.props).toMatchObject({ workroom: room, text: "見て", removeOnRead: true })
  expect(stand() ?? NO_STATE).toBe(NO_STATE)
})

test("付けたレコードの伝言を開き、書き直して再送する", () => {
  const { store, room, ticket, screen, command, stand, notes } = ready()
  const record = { subject: TICKET, id: ticket }
  command(screen, "@matomezu/base:tell-ai", { anchors: [ticket], record })
  store.setPluginState(NOTE_STAND.id, screen, { ...(stand() as object), workroom: room, text: "見て" } as never)
  command(screen, "@matomezu/base:note-send")
  const note = notes()[0]?.id as string
  expect(command(screen, "@matomezu/base:note-open", { note, subject: TICKET, record: ticket })).toBe(true)
  expect(stand()).toEqual({ on: { subject: TICKET, record: ticket }, note })
  // 書き直していなければ送れない
  expect(command(screen, "@matomezu/base:note-send")).toBe(false)
  store.setPluginState(NOTE_STAND.id, screen, { ...(stand() as object), text: "やはりこちら" } as never)
  expect(command(screen, "@matomezu/base:note-send")).toBe(true)
  expect(notes()[0]?.props).toMatchObject({ text: "やはりこちら" })
})

test("ステージでも、レコードを名指した物（リリースノートの行など）に伝言を付け、開いて再送する（送るコマンドは付けた伝言をステージからも読む）", () => {
  const { store, room, ticket, command, notes } = ready()
  showFirstBook(store)
  const stage = "s1"
  const screen = screenOfStage(store.state.getState().window, stage)?.id ?? ""
  const stand = () => pluginValueOf(store.state.getState().pluginValues, screen, NOTE_STAND)
  const record = { subject: TICKET, id: ticket }
  expect(command(stage, "@matomezu/base:tell-ai", { anchors: [ticket], record })).toBe(true)
  expect(stand()).toMatchObject({ on: { subject: TICKET, record: ticket }, note: NEW_NOTE })
  store.setPluginState(NOTE_STAND.id, screen, { ...(stand() as object), workroom: room, text: "見て" } as never)
  expect(command(stage, "@matomezu/base:note-send")).toBe(true)
  const note = notes()[0]?.id as string
  expect(command(stage, "@matomezu/base:note-open", { note, subject: TICKET, record: ticket })).toBe(true)
  expect(command(stage, "@matomezu/base:note-send")).toBe(false)
  store.setPluginState(NOTE_STAND.id, screen, { ...(stand() as object), text: "やはりこちら" } as never)
  expect(command(stage, "@matomezu/base:note-send")).toBe(true)
  expect(notes()).toHaveLength(1)
  expect(notes()[0]?.props).toMatchObject({ text: "やはりこちら" })
})
