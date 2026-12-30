// チャートの編集のダイアログ: 断られたら本当の訳を出し、書き直すと消す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { WRITTEN } from "../../../../web/src/plugin-api"
import { CHART, CHART_EDIT_DIALOG } from "../../../../web/src/plugins/page-types/data/chart/chart"
import { freezePlugin } from "../../../freeze"
import { writeRich } from "../../../rich-input"
import { renderScreen } from "../../../screen"

afterEach(cleanup)

test("認可ステップが止めたら、紙に収まらないとは言わず、そのステップの名前を出す", () => {
  const store = renderScreen({ added: [freezePlugin(["@matomezu/paper:item-update"])] })
  let item = ""
  act(() => {
    const done = store.actions.perform(
      "@matomezu/paper:item-place",
      { item: CHART.id, at: { x: 100, y: 100 } },
      { page: "p1" },
    )
    if (done.ok) item = (done.result as { item: string }).item
    store.actions.openDialog("s1", CHART_EDIT_DIALOG.id, { page: "p1", item, update: () => WRITTEN })
  })
  const dialog = screen.getByRole("dialog", { name: "チャートの編集" })
  fireEvent.click(within(dialog).getByRole("button", { name: "確定" }))
  expect(within(dialog).getByText("凍結")).toBeTruthy()
  expect(within(dialog).queryByText("紙に収まりません")).toBeNull()
  act(() => writeRich(within(dialog).getByRole("textbox", { name: "キャプション" }), "売上"))
  expect(within(dialog).queryByText("凍結")).toBeNull()
})
