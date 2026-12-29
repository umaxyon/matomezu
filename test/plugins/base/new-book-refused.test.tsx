// ブックを作るダイアログ: 名前の重なりのほかで断られても、訳を出して開いたままにする
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { NEW_BOOK_DIALOG } from "../../../web/src/plugins/base/book-new"
import { freezePlugin } from "../../freeze"
import { renderScreen } from "../../screen"

afterEach(cleanup)

test("認可ステップが止めたら、そのステップの名前を出す", () => {
  const store = renderScreen({ added: [freezePlugin(["@matomezu/base:book-create"])] })
  act(() => void store.actions.openDialog("s1", NEW_BOOK_DIALOG.id))
  const dialog = screen.getByRole("dialog", { name: "新しいブック" })
  fireEvent.change(within(dialog).getByLabelText("ブックの名前"), { target: { value: "新しい物" } })
  fireEvent.click(within(dialog).getByRole("button", { name: "作成" }))
  expect(within(dialog).getByText("凍結")).toBeTruthy()
})
