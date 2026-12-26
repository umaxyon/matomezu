// 図面の自動で整列の確認のダイアログ（drawing/AlignDialog.tsx）: 線の端の固定を外す切り替え（断られたときの表示は、同じ枠の base の AlignDialogFrame をフローチャートの画面のテストで）

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import { connectorsOf, shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { screenOf } from "../../../../web/src/core/window"
import { addPageIn, createBookIn } from "../../../../web/src/plugins/base"
import { PAGE_ALIGN_DIALOG } from "../../../../web/src/plugins/page-types/drawing/actions"
import { renderScreen } from "../../../screen"

afterEach(cleanup)

// ブックを作り、図面のページを 1 つ足して開き、形を n 個横に並べて順につなぐ
function drawing(n: number) {
  const store = renderScreen({ books: [] })
  act(() => {
    expect(createBookIn(store, "s1", { into: HOME_ID, title: "図" })).toBe(true)
  })
  const id = (screenOf(store.state.getState().window).stages[0]!.opened as { outermost: { id: string } }).outermost.id
  act(() => {
    expect(addPageIn(store, "s1", { type: "@matomezu/drawing:drawing", title: "p1" })).toBe(true)
  })
  const page = () => pagesOf(store.state.getState().books[id] as Book)[0]!
  act(() => {
    for (let i = 0; i < n; i++)
      store.actions.perform(
        "@matomezu/paper:item-place",
        { item: "@matomezu/shape:shape-rounded", at: { x: 20 + i * 200, y: 100 }, props: { caption: `s${i}` } },
        { page: page().id },
      )
  })
  const ids = shapesOf(page()).map(s => s.id)
  act(() => {
    for (let i = 1; i < ids.length; i++)
      store.actions.perform("@matomezu/line:line-connect", { from: ids[i - 1]!, to: ids[i]! }, { page: page().id })
  })
  const open = () => {
    act(() => store.actions.openDialog("s1", PAGE_ALIGN_DIALOG.id, { page: page().id }))
    return screen.getByRole("dialog", { name: "自動で整列" })
  }
  return { store, page, open }
}

test("端を固定した線が無ければ切り替えを出さず、あれば出す。オンにして実行すると端の固定も外す（最初はオフで残す）", () => {
  const f = drawing(3)
  expect(within(f.open()).queryByRole("switch")).toBeNull()
  cleanup()
  const g = drawing(3)
  const line = connectorsOf(g.page())[0]!
  act(() => {
    expect(
      g.store.actions.perform("@matomezu/line:line-update", { line: line.id, props: { exitAt: 0.3 } } as never, {
        page: g.page().id,
      }).ok,
    ).toBe(true)
  })
  const dialog = g.open()
  const toggle = within(dialog).getByRole("switch", { name: "線の端の固定を外す" })
  expect(toggle.getAttribute("aria-checked")).toBe("false")
  fireEvent.click(toggle)
  fireEvent.click(within(dialog).getByRole("button", { name: "実行" }))
  expect(screen.queryByRole("dialog", { name: "自動で整列" })).toBeNull()
  expect((connectorsOf(g.page())[0]!.props as { exitAt?: number }).exitAt).toBeUndefined()
})
