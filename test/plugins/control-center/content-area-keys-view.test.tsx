// 利用者パネルの画面のボタン: 吹き出しに、その画面に替えるキー（郵便箱 M・書庫 B・プロジェクト P）が出て、画面で m・b・p を押すと替わる。テキストFormの中で打っても替わらない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { CONTROL_CENTER_MESSAGES } from "../../../web/src/plugins/control-center/messages"
import { SAMPLE_BOOKS } from "../../sample-books"
import { showCenter } from "../../support"
import { renderScreen } from "../../ui/support"

afterEach(cleanup)

// コントロールセンターをカレントスクリーンにして描く
const renderCenter = () => {
  const store = renderScreen({ books: SAMPLE_BOOKS })
  act(() => showCenter(store))
}
// 利用者パネル（全体設定の歯車のあるパネル）の中のボタン（フッタの郵便箱のボタンなど、同じ名前の物がほかにもある）
const tile = (name: string) => {
  const panel = screen.getByRole("button", { name: "全体設定", hidden: true }).closest("section")
  if (!(panel instanceof HTMLElement)) throw new Error("no user panel")
  return within(panel).getByRole("button", { name, hidden: true })
}
const keyOf = (name: string) => tile(name).parentElement?.querySelector("kbd")?.textContent

test("郵便箱・書庫・プロジェクトのボタンの吹き出しに M・B・P が出る（横断検索には足さない）", () => {
  renderCenter()
  expect(keyOf(CONTROL_CENTER_MESSAGES.Mailbox.ja)).toBe("M")
  expect(keyOf(CONTROL_CENTER_MESSAGES.Library.ja)).toBe("B")
  expect(keyOf(CONTROL_CENTER_MESSAGES.Projects.ja)).toBe("P")
  expect(keyOf("横断検索")).toBeUndefined()
})

test("m・b・p を押すと、その画面のボタンが押された状態になる。テキストFormの中で打っても替わらない", () => {
  renderCenter()
  const press = (target: Element, key: string) => fireEvent.keyDown(target, { key, code: `Key${key.toUpperCase()}` })
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
  press(document.body, "m")
  expect(tile("郵便箱").getAttribute("aria-pressed")).toBe("true")
  press(document.body, "b")
  expect(tile("書庫").getAttribute("aria-pressed")).toBe("true")
  const input = document.createElement("input")
  document.body.append(input)
  press(input, "p")
  expect(tile("書庫").getAttribute("aria-pressed")).toBe("true")
  input.remove()
  press(document.body, "p")
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
})
