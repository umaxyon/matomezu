// 利用者パネルのボタン: 吹き出しに、その画面に替えるキー（郵便箱 M・書庫 B・プロジェクト P）と横断検索のキーが出て、画面で m・b・p を押すと替わる。テキストFormの中で打っても替わらない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { currentScreen } from "../../../web/src/core/window"
import { CONTENT_AREA } from "../../../web/src/plugins/control-center/control-center"
import { CONTROL_CENTER_MESSAGES } from "../../../web/src/plugins/control-center/messages"
import { renderScreen } from "../../screen"
import { showCenter } from "../../support"

afterEach(cleanup)

// コントロールセンターをカレントスクリーンにして描く
const renderCenter = () => {
  const store = renderScreen()
  act(() => showCenter(store))
}
// 利用者パネル（全体設定の歯車のあるパネル）の中のボタン（フッタの郵便箱のボタンなど、同じ名前の物がほかにもある）
const tile = (name: string) => {
  const panel = screen.getByRole("button", { name: "全体設定", hidden: true }).closest("section")
  if (!(panel instanceof HTMLElement)) throw new Error("no user panel")
  return within(panel).getByRole("button", { name, hidden: true })
}
// 乗せて出した吹き出し（body の最後に描く）に添えたキー
const keyOf = (name: string) => {
  const target = tile(name)
  fireEvent.pointerEnter(target)
  const key = document.body.lastElementChild?.querySelector("kbd")?.textContent
  fireEvent.pointerLeave(target)
  return key
}

test("郵便箱・書庫・プロジェクトのボタンの吹き出しに M・B・P が出て、横断検索のボタンにもそのキーが出る", () => {
  renderCenter()
  expect(keyOf(CONTROL_CENTER_MESSAGES.Mailbox.ja)).toBe("M")
  expect(keyOf(CONTROL_CENTER_MESSAGES.Library.ja)).toBe("B")
  expect(keyOf(CONTROL_CENTER_MESSAGES.Projects.ja)).toBe("P")
  expect(keyOf("横断検索")).toBeTruthy()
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

test("場所の値が置かれていない画面を指してプロジェクトに落ちた間も、道具の切り替えを出し、［プロジェクト］を押すと値も直る", () => {
  const store = renderScreen()
  act(() => showCenter(store))
  const here = currentScreen(store.state.getState().window).id
  act(() => store.setPluginState(CONTENT_AREA.id, here, "@someone/gone:area"))
  expect(JSON.stringify(store.address())).toContain("@someone/gone:area")
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
  const panel = tile("プロジェクト").closest("section")?.parentElement
  if (!(panel instanceof HTMLElement)) throw new Error("no user panel")
  expect(panel.querySelector("[data-tool]")).not.toBeNull()
  fireEvent.click(tile("プロジェクト"))
  expect(JSON.stringify(store.address())).not.toContain("@someone/gone:area")
})
