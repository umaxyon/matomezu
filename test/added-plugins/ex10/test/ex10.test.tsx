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
import EX10_UI from "../ui"

afterEach(cleanup)

const make = () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX10_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // Show the first book in the window (if there is no book, open a book screen with a stage that has nothing open)
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return instance
}

test("changing a value declared without stage binding puts it into the address, and it is a navigation because push was declared", () => {
  const instance = make()
  const before = instance.address()
  expect(before.window).toEqual({})
  fireEvent.click(screen.getByRole("button", { name: "タブ 2" }))
  const after = instance.address()
  expect(after.window).toEqual({ "ex10:tab": "two" })
  expect(instance.pushing().has("ex10:tab")).toBe(true)
  expect(document.querySelector("[data-ex10-tabs]")?.getAttribute("data-tab")).toBe("two")
})

test("applying the address values replaces the declared value as a whole, and values not matching the shape or unknown ids are dropped", () => {
  const instance = make()
  const at = instance.address()
  act(() => instance.locate({ ...at, window: { "ex10:tab": "two", "ex10:nope": 1 } }))
  expect(instance.address().window).toEqual({ "ex10:tab": "two" })
  act(() => instance.locate({ ...at, window: { "ex10:tab": "three" } }))
  expect(instance.address().window).toEqual({})
  act(() => instance.locate({ ...at, window: {} }))
  expect(document.querySelector("[data-ex10-tabs]")?.getAttribute("data-tab")).toBe("one")
})
