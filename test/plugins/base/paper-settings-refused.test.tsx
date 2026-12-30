// 基本設定のダイアログの紙の入力: 形か線が紙に収まらない紙は押せず、その理由を添える（PaperControls.tsx）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { A3, A5 } from "../../../web/src/plugins/base/looks/papers"
import { drawingPage, testBook } from "../../lineup"
import { renderScreen } from "../../screen"

afterEach(cleanup)

const box = (id: string, x: number, y: number) => ({
  id,
  item: "@matomezu/shape:shape-rounded",
  x,
  y,
  w: 120,
  h: 48,
  props: {},
})

test("入らない紙は、形が入らないか線だけが入らないかの理由を添えて押せない", () => {
  // 上の端に並べた形の、間の形をよける線が紙の上へ出る。A5 には右端の形も入らない
  const line = { id: "over", item: "@matomezu/line:connector-line", from: "a", to: "c", props: {} }
  const items = [box("a", 100, 0), box("b", 300, 0), box("c", 900, 0), line]
  const store = renderScreen({ books: [testBook("b1", "ブック", [drawingPage("p1", { items })])] })
  act(() => store.actions.openBook("s1", "b1"))
  fireEvent.contextMenu(screen.getByRole("img", { name: "紙" }))
  fireEvent.click(screen.getByRole("menuitem", { name: "基本設定…" }))
  const dialog = screen.getByRole("dialog", { name: "基本設定" })
  const papers = within(dialog).getByLabelText("紙のサイズ") as HTMLSelectElement
  const option = (paper: string) => [...papers.options].find(o => o.value === paper)!
  expect(option(A3.id).disabled).toBe(true)
  expect(option(A3.id).textContent).toContain("線が紙に入りません")
  expect(option(A5.id).disabled).toBe(true)
  expect(option(A5.id).textContent).toContain("形が紙に入りません")
})

test("可変ページの切り替えは、形が入らなくなるか線だけが入らなければ今の値のまま押せず、その理由を下に添える", () => {
  const over = { id: "over", item: "@matomezu/line:connector-line", from: "a", to: "c", props: {} }
  const wide = drawingPage("p1", { grows: "right-down", items: [box("a", 100, 100), box("b", 1300, 100)] })
  const top = drawingPage("p1", { items: [box("a", 100, 0), box("b", 300, 0), box("c", 500, 0), over] })
  for (const [page, checked, why] of [
    [wide, "true", "形が紙に入りません"],
    [top, "false", "線が紙に入りません"],
  ] as const) {
    const store = renderScreen({ books: [testBook("b1", "ブック", [page])] })
    act(() => store.actions.openBook("s1", "b1"))
    fireEvent.contextMenu(screen.getByRole("img", { name: "紙" }))
    fireEvent.click(screen.getByRole("menuitem", { name: "基本設定…" }))
    const dialog = screen.getByRole("dialog", { name: "基本設定" })
    const grow = within(dialog).getByRole("switch", { name: "可変ページにする" }) as HTMLButtonElement
    expect([grow.disabled, grow.getAttribute("aria-checked")]).toEqual([true, checked])
    expect(within(dialog).getByText(why)).toBeTruthy()
    cleanup()
  }
})
