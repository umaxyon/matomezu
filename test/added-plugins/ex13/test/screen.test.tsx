// ex13 screen: lists the memos read with a condition; marking one done removes it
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
import EX13_UI from "../ui"

afterEach(cleanup)

test("memo screen: shows the undone memos of this board newest first, and ✓ marks one done and removes it", () => {
  const m = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX13_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  for (const t of ["a1", "a2", "a3"]) m.actions.perform("ex13:memo-add", { board: "a", text: t })
  m.actions.perform("ex13:memo-add", { board: "b", text: "b1" })
  render(
    <MatomezuProvider instance={m} layout={placeAdded(DEFAULT_LAYOUT, m.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => {
    m.actions.openScreen("ex13:memo-screen", { board: "a" })
  })
  // A memo row is a row with a ✓ button (the list in the control center behind is not counted)
  const items = () => screen.getAllByRole("button", { name: "✓" }).map(b => b.closest("li")?.firstChild?.textContent)
  expect(items()).toEqual(["a3", "a2", "a1"])
  fireEvent.click(screen.getAllByRole("button", { name: "✓" })[0] as HTMLElement)
  expect(items()).toEqual(["a2", "a1"])
})
