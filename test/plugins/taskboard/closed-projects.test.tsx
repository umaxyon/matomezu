// 閉じたプロジェクト: 書庫のゴミ箱の帯（base のスロット trash-tools）に［閉じたプロジェクト（N）］を置き、ダイアログに閉じたプロジェクトの行を出す。
// ［削除］は確かめてから project-remove を行う
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { CLOSED_PROJECTS_DIALOG } from "../../../web/src/plugins/taskboard/closed-projects"
import { CLOSED_PROJECTS_BUTTON } from "../../../web/src/plugins/taskboard/closed-projects/ui"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket/ticket"
import { DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { renderScreen } from "../../screen"

afterEach(cleanup)

test("［閉じたプロジェクト］は、既定の UI マッピングでゴミ箱の帯のスロットに置く", () => {
  expect(DEFAULT_LAYOUT.slots["@matomezu/base:trash-tools"]).toEqual([CLOSED_PROJECTS_BUTTON.id])
})

test("ダイアログには閉じたプロジェクトだけをチケットの数と出し、［削除］を確かめてから消す", async () => {
  const store = renderScreen()
  const added = (name: string, prefix: string) => {
    const done = store.actions.perform("@matomezu/taskboard:project-add", { name, prefix })
    return done.ok ? (done.result as { project: string }).project : ""
  }
  const closed = added("閉じた", "C-")
  added("開いた", "O-")
  store.actions.perform("@matomezu/taskboard:ticket-add", { project: closed, name: "t", lane: "unsorted" })
  store.actions.perform("@matomezu/taskboard:project-close", {}, { record: closed })
  act(() => store.actions.openDialog("s1", CLOSED_PROJECTS_DIALOG.id))
  const dialog = screen.getByRole("dialog", { name: "閉じたプロジェクト" })
  const rows = within(dialog).getAllByRole("listitem")
  expect(rows.map(r => r.textContent)).toEqual(["閉じたチケット 1 件削除"])
  fireEvent.click(within(rows[0] as HTMLElement).getByRole("button", { name: "削除" }))
  fireEvent.click(screen.getByRole("button", { name: "削除する" }))
  await act(async () => {})
  const left = (kind: string) => Object.keys(store.state.getState().records[kind] ?? {}).length
  expect([left(PROJECT.id), left(TICKET.id)]).toEqual([1, 0])
  expect(within(dialog).getByText("閉じたプロジェクトはありません")).toBeTruthy()
})

test("常駐がバックアップを取れずに断ったら、消さなかったとダイアログに出す", async () => {
  const store = renderScreen()
  const done = store.actions.perform("@matomezu/taskboard:project-add", { name: "閉じた", prefix: "C-" })
  const project = done.ok ? (done.result as { project: string }).project : ""
  store.actions.perform("@matomezu/taskboard:project-close", {}, { record: project })
  Object.assign(store.actions, { performConfirmed: async () => ({ ok: false, reason: "backup-failed" }) })
  act(() => store.actions.openDialog("s1", CLOSED_PROJECTS_DIALOG.id))
  const dialog = screen.getByRole("dialog", { name: "閉じたプロジェクト" })
  fireEvent.click(within(dialog).getByRole("button", { name: "削除" }))
  fireEvent.click(screen.getByRole("button", { name: "削除する" }))
  await act(async () => {})
  expect(within(dialog).getByText("バックアップを取れなかったので、削除しませんでした")).toBeTruthy()
  expect(Object.keys(store.state.getState().records[PROJECT.id] ?? {})).toEqual([project])
})
