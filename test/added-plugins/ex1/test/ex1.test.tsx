import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import {
  BUILTIN_CONTROL_CENTER,
  BUILTIN_UI,
  createMatomezu,
  DEFAULT_LAYOUT,
  MatomezuProvider,
  placeAdded,
  WindowRoot,
} from "matomezu/testing"
import EX1_UI from "../ui"

afterEach(cleanup)

// Assembled from only the built-in plugins and ex1; as in the running matomezu screen, it is drawn with the UI mapping added where plugins asked to be placed
const make = () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX1_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // Show the first book in the window (if there is none, open the book screen of a stage that opens nothing)
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return instance
}

test("a button that asked to be placed appears in the row above the stage, and its own command and dialog work", () => {
  const instance = make()
  fireEvent.click(screen.getByRole("button", { name: "あいさつする" }))
  expect(screen.getByRole("dialog", { name: "あいさつする" }).textContent).toContain("こんにちは、MATOMEZU")
  // Changing the language with a command that takes arguments also changes its own texts
  fireEvent.click(screen.getByRole("button", { name: "言語を切り替える" }))
  expect(instance.state.getState().lang).toBe("en")
  expect(screen.getByRole("dialog", { name: "Say hello" }).textContent).toContain("Hello, MATOMEZU")
})

test("with the brought-in language, both its own texts and the built-in texts are translated", () => {
  const instance = make()
  expect(instance.catalog.core.languages.get("fr")).toBe("Français")
  act(() => {
    instance.actions.command("s1", "ex1:lang", "fr")
  })
  expect(screen.getByRole("button", { name: "Dire bonjour" })).toBeTruthy()
})

test("the user can change the added user setting, and the plugin can read it in its own UI", () => {
  const instance = make()
  const name = { "ex1:greeting-name": "taro" }
  expect(instance.actions.perform("@matomezu/base:settings-set", { values: name }).ok).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "あいさつする" }))
  expect(screen.getByRole("dialog", { name: "あいさつする" }).textContent).toContain("こんにちは、TARO")
  // A value that does not fit the shape is refused
  expect(instance.actions.perform("@matomezu/base:settings-set", { values: { "ex1:greeting-name": "" } }).ok).toBe(
    false,
  )
})

test("a command that receives the right-clicked item passes it to the dialog for that item", () => {
  const instance = make()
  act(() => {
    instance.actions.command("s1", "ex1:inspect", { item: "a1" })
  })
  expect(screen.getByRole("dialog", { name: "アイテムを調べる" }).textContent).toContain("アイテム a1")
})

test("a built-in dialog can be replaced with its own", () => {
  const instance = make()
  act(() => instance.actions.openDialog("s1", "@matomezu/base:settings-dialog", { tab: "page", page: "p1" }))
  expect(screen.getByRole("dialog", { name: "ex1 のページの設定" })).toBeTruthy()
})

test("the menus it asked to be placed in and the default keys are included", () => {
  const instance = make()
  const layout = placeAdded(DEFAULT_LAYOUT, instance.plugins)
  expect(layout.menus["@matomezu/base:stage-menu"]?.at(-1)).toBe("ex1:hello")
  expect(layout.contextMenus?.["@matomezu/paper:item-context"]?.slice(-2)).toEqual(["-", "ex1:inspect"])
  expect([...instance.catalog.store.keys.values()].map(k => k.binding.command)).toContain("ex1:hello")
})
