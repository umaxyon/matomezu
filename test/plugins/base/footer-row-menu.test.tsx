// フッタ行の空きの右クリックのメニュー（footer-row-context）: ブックの並びを選ぶ行だけを出し、選ぶとそのタブを開く。ロック中のページには鍵、指す先の無い参照エントリは「No Data」。
// タブとボタンの上の右クリックは、タブのメニューのまま・開かない。並びが空なら開かない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import type { ReferenceEntry } from "../../../web/src/core/schema/book"
import { FOOTER_ROW_CONTEXT } from "../../../web/src/plugins/base/workspace/footer-row-menu"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { renderScreen } from "../../screen"

afterEach(cleanup)

const BOOK = testBook("x", "設計ノート", [
  drawingPage("p1", { title: "表紙" }),
  drawingPage("p2", { title: "要件メモ" }),
  testBinder("b1", "スライド", SLIDE, testPage(SLIDE, "s1", { title: "1" })),
])

const tabs = () => screen.getByRole("tablist", { name: "設計ノート" })

test("タブの並びの空きを右クリックすると、並びと同じ順の行だけのメニューが開き、今のタブに印が付く", () => {
  const store = renderScreen({ books: [BOOK] })
  act(() => {
    fireEvent.contextMenu(tabs())
  })
  expect(store.state.getState().contextMenu?.id).toBe(FOOTER_ROW_CONTEXT)
  const menu = screen.getByRole("menu")
  const rows = within(menu).getAllByRole("menuitemradio")
  expect(rows.map(r => r.textContent)).toEqual(["表紙", "要件メモ", "スライド"])
  expect(rows.map(r => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false"])
  // 先頭の道具の行（leadMenu）は付けない
  expect(within(menu).queryAllByRole("menuitem")).toHaveLength(0)
})

test("行を選ぶと、そのタブを押したのと同じに開く", () => {
  renderScreen({ books: [BOOK] })
  act(() => {
    fireEvent.contextMenu(tabs())
  })
  act(() => {
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitemradio", { name: "要件メモ" }))
  })
  expect(screen.queryByRole("menu")).toBeNull()
  expect(within(tabs()).getByRole("tab", { name: "要件メモ" }).getAttribute("aria-selected")).toBe("true")
})

test("タブの上の右クリックは、タブのメニューを開く", () => {
  renderScreen({ books: [BOOK] })
  act(() => {
    fireEvent.contextMenu(within(tabs()).getByRole("tab", { name: "要件メモ" }))
  })
  const menu = screen.getByRole("menu")
  expect(within(menu).queryAllByRole("menuitemradio")).toHaveLength(0)
  expect(within(menu).getByRole("menuitem", { name: "分割で開く" })).toBeTruthy()
})

test("ロック中のページの行には鍵の印が付き、指す先の無い参照エントリの行は「No Data」と出る", () => {
  const gone: ReferenceEntry = { kind: "reference", id: "r1", of: { kind: "page", id: "nowhere" } }
  renderScreen({ books: [testBook("x", "設計ノート", [drawingPage("p1", { title: "表紙", locked: true }), gone])] })
  act(() => {
    fireEvent.contextMenu(tabs())
  })
  const rows = within(screen.getByRole("menu")).getAllByRole("menuitemradio")
  expect(within(rows[0]!).getByRole("img", { name: "ロック中" })).toBeTruthy()
  expect(rows[1]!.textContent).toBe("No Data")
  expect(within(rows[1]!).queryByRole("img", { name: "ロック中" })).toBeNull()
})

test("＋のボタンの上と、並びが空のブックでは開かない", () => {
  const store = renderScreen({ books: [BOOK] })
  act(() => {
    fireEvent.contextMenu(within(tabs()).getByRole("button", { name: "ページを足す" }))
  })
  expect(store.state.getState().contextMenu).toBeNull()
  cleanup()
  const empty = renderScreen({ books: [testBook("e", "空のブック", [])] })
  act(() => {
    fireEvent.contextMenu(screen.getByRole("tablist", { name: "空のブック" }))
  })
  expect(empty.state.getState().contextMenu).toBeNull()
})
