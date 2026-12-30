// レーンをつまんで並べ替える間、ポインタに付いてくるレーンの名前の絵文字も、選んだ絵文字セットの絵で描く
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { PROJECT, type Project } from "../../../web/src/plugins/taskboard/project"
import { PROJECT_SETTINGS_DIALOG } from "../../../web/src/plugins/taskboard/project-settings"
import { renderScreen } from "../../screen"

afterEach(cleanup)

test("プロジェクト設定でつまんだレーンの写しは、絵文字を 1 字ずつの箱に分けて描く", () => {
  const store = renderScreen()
  act(() => {
    store.actions.perform("@matomezu/taskboard:project-add", { name: "P", prefix: "A-" })
  })
  const project = Object.values(store.state.getState().records[PROJECT.id] ?? {})[0] as Project
  const lanes = project.lanes.map((lane, i) => ("name" in lane && i === 0 ? { ...lane, name: "🌸 花" } : lane))
  act(() => {
    store.actions.perform("@matomezu/taskboard:project-update", { lanes }, { record: project.id })
    store.actions.openDialog("s1", PROJECT_SETTINGS_DIALOG.id, { project: project.id })
  })
  const dialog = within(screen.getByRole("dialog"))
  fireEvent.click(dialog.getByRole("tab", { name: "レーン" }))
  const row = dialog.getByTitle("🌸 花").closest("[data-reorder]") as HTMLElement
  const grip = row.querySelector<HTMLElement>('[aria-hidden="true"]')!
  fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 5, clientY: 5 })
  fireEvent.pointerMove(grip, { pointerId: 1, clientX: 5, clientY: 40 })
  const ghost = document.querySelector<HTMLElement>("[data-drag-ghost]")!
  expect(within(ghost).getByText("🌸")).toBeTruthy()
})
