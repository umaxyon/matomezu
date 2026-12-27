// プロジェクト設定のタグプロンプト・レーンプロンプトの見出しの横の (?): 押すと何を書くかの説明が出て、入力Form へフォーカスは移らない。入力Form は見出しの名前で引ける
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { PROJECT_SETTINGS_DIALOG } from "../../../web/src/plugins/taskboard/project-settings"
import { renderScreen } from "../../screen"

afterEach(cleanup)

test.each([
  ["チケットタグ", "タグプロンプト", "バグ", "どんなチケットに付けるタグか"],
  ["レーン", "レーンプロンプト", "作業中", "どんなチケットを置くレーンか"],
])("%s の区分の「%s」の (?) を押すと説明が出て、(?) は入力Form の label の外にある", (tab, name, row, text) => {
  const store = renderScreen()
  act(() => {
    store.actions.perform("@matomezu/taskboard:project-add", { name: "P", prefix: "A-" })
  })
  const project = Object.keys(store.state.getState().records[PROJECT.id] ?? {})[0] as string
  act(() => store.actions.openDialog("s1", PROJECT_SETTINGS_DIALOG.id, { project }))
  const dialog = within(screen.getByRole("dialog"))
  fireEvent.click(dialog.getByRole("tab", { name: tab }))
  fireEvent.click(dialog.getByText(row))
  expect(dialog.getByRole("textbox", { name })).toBeTruthy()
  const help = dialog.getByRole("button", { name })
  expect(help.closest("label")).toBeNull() // label の中にあると、ブラウザが押したときに入力Form へフォーカスを移す
  fireEvent.click(help)
  expect(screen.getByText(text, { exact: false })).toBeTruthy()
})
