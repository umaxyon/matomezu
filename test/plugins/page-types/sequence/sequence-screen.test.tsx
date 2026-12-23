// シーケンス図のページの画面: ライフラインの絵と色のスタンド

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import { screenOf } from "../../../../web/src/core/window"
import { createBookIn } from "../../../../web/src/plugins/base"
import { ICON_SERVER } from "../../../../web/src/plugins/page-types/sequence/lifeline-icon"
import type { Lifeline } from "../../../../web/src/plugins/page-types/sequence/steps"
import { renderScreen } from "../../../screen"

afterEach(cleanup)

// ライフライン a・b のシーケンス図を開く
function setup(a: Record<string, unknown> = {}) {
  const store = renderScreen({ books: [] })
  act(() => {
    expect(createBookIn(store, "s1", { into: HOME_ID, title: "図" })).toBe(true)
  })
  const id = (screenOf(store.state.getState().window).stages[0]!.opened as { outermost: { id: string } }).outermost.id
  act(() => {
    const done = store.actions.perform(
      "@matomezu/base:page-add",
      {
        type: "@matomezu/sequence:sequence",
        title: "p1",
        fields: {
          lifelines: [
            { key: "a", caption: "利用者", ...a },
            { key: "b", caption: "サーバー" },
          ],
          steps: [],
        },
      },
      { book: id },
    )
    if (!done.ok) throw new Error(JSON.stringify(done))
  })
  const first = () =>
    (pagesOf(store.state.getState().books[id]!)[0] as unknown as { lifelines: Lifeline[] }).lifelines[0]!
  // ライフライン a のメニューの item から、スタンドを開く
  const open = (item: RegExp, name: string) => {
    const el = screen.getByRole("img", { name: "紙" }).querySelector(`[data-lifeline="${first().id}"]`) as HTMLElement
    fireEvent.contextMenu(el)
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: item }))
    return screen.getByRole("group", { name })
  }
  return { first, open }
}

const pickRed = (stand: HTMLElement) => {
  fireEvent.click(within(stand).getByRole("button", { name: "好きな色" }))
  const text = within(within(stand).getByRole("dialog", { name: "色を選ぶ" })).getByRole("textbox")
  fireEvent.change(text, { target: { value: "#ff0000" } })
  fireEvent.keyDown(text, { key: "Enter" })
}

test("箱の中の絵と色: 絵は押すとすぐ替わり開いたまま。代表色と「なし」は塗って閉じる。好きな色は外を押すと塗って閉じ、Esc は塗らずに閉じる", () => {
  const { first, open } = setup()
  const look = "箱の中の絵と色"
  const stand = () => open(/^箱の中の絵と色/, look)
  const closed = () => expect(screen.queryByRole("group", { name: look })).toBeNull()
  const at = stand()
  fireEvent.click(within(at).getByRole("button", { name: "サーバー" }))
  expect(first().icon).toBe(ICON_SERVER.id)
  fireEvent.click(within(at).getByRole("button", { name: "絵なし" }))
  expect(first().icon).toBeUndefined()
  fireEvent.click(within(at).getByRole("button", { name: "テーマの色 1" }))
  closed()
  expect(first().color).toBe("primary")
  pickRed(stand())
  fireEvent.keyDown(window, { key: "Escape" })
  closed()
  expect(first().color).toBe("primary")
  pickRed(stand())
  fireEvent.pointerDown(document.body)
  closed()
  expect(first().color).toBe("#ff0000")
  fireEvent.click(within(stand()).getByRole("button", { name: "なし" }))
  closed()
  expect(first().color).toBeUndefined()
})

test("絵で描くライフラインは、色の行だけのスタンドで色を選ぶ", () => {
  const { first, open } = setup({ picture: { shape: "@matomezu/art:shape-person" } })
  const stand = open(/^色/, "色")
  expect(within(stand).queryByRole("button", { name: "絵なし" })).toBeNull()
  fireEvent.click(within(stand).getByRole("button", { name: "テーマの色 2" }))
  expect(screen.queryByRole("group", { name: "色" })).toBeNull()
  expect(first().color).toBe("secondary")
})
