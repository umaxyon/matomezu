// Checks, with ex8 (which has its own presentation), that the presentation view draws the cards of the opened page and redraws when the page field `cards` is changed with base's `page-update`

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { addPageIn, createBookIn, pagesOf, themeFits, themesFor } from "matomezu"
import {
  BUILTIN_CONTROL_CENTER,
  BUILTIN_UI,
  createMatomezu,
  DEFAULT_LAYOUT,
  MatomezuProvider,
  openedIn,
  placeAdded,
  stagePlacesOf,
  WindowRoot,
  withStagePlaces,
} from "matomezu/testing"
import EX8_UI from "../ui"

afterEach(cleanup)

test("opening a deck makes the card presentation view lay out the cards of the page (and says there are none if there are no cards)", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX8_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // Show the first book in the window (if there is no book, open the book screen of a stage that opens nothing)
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => {
    expect(createBookIn(instance, "s1", { title: "単語帳" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex8:deck", title: "1" })).toBe(true)
  })
  expect(document.querySelector("[data-ex8-deck] p")?.textContent).toBe("カードがありません")
  const page = pagesOf(instance.state.getState().books[book]!)[0]!.id
  act(() => {
    expect(
      instance.actions.perform("@matomezu/base:page-update", { fields: { cards: ["りんご", "みかん"] } }, { page }).ok,
    ).toBe(true)
  })
  expect([...document.querySelectorAll("[data-ex8-card]")].map(c => c.textContent)).toEqual(["りんご", "みかん"])
})

test("the right-click of a deck that declares itself as the page menu lists the base's common rows (split screen, preferences..., open library, and so on)", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX8_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => {
    expect(createBookIn(instance, "s1", { title: "単語帳" })).toBe(true)
    expect(addPageIn(instance, "s1", { type: "ex8:deck", title: "1" })).toBe(true)
  })
  fireEvent.contextMenu(document.querySelector("[data-ex8-deck]")!, { clientX: 40, clientY: 50 })
  const rows = within(screen.getByRole("menu"))
    .getAllByRole("menuitem")
    .map(b => b.textContent)
  expect(rows).toContain("画面を分割")
  expect(rows.slice(-2)).toEqual(["基本設定…", "書庫を開く"])
})

test("a theme of an added theme type (chalkboard) can be used only on deck pages that use it, not on drawing pages", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX8_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // Show the first book in the window (if there is no book, open the book screen of a stage that opens nothing)
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  const catalog = instance.catalog.core
  expect(themesFor(catalog, "ex8:deck").map(t => t.id)).toEqual(["@matomezu/base:standard", "ex8:chalk"])
  expect(themeFits(catalog, "@matomezu/drawing:drawing", "ex8:chalk")).toBe(false)
})

test("the card order is kept in the screen location (restored after a reload), and the card selected by pressing is not", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX8_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // Show the first book in the window (if there is no book, open the book screen of a stage that opens nothing)
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => {
    createBookIn(instance, "s1", { title: "単語帳" })
    addPageIn(instance, "s1", { type: "ex8:deck", title: "1" })
  })
  const book = (openedIn(instance) as { book: string }).book
  const page = pagesOf(instance.state.getState().books[book]!)[0]!.id
  act(() => {
    instance.actions.perform(
      "@matomezu/base:page-update",
      { fields: { cards: ["みかん", "りんご", "いちご"] } },
      { page },
    )
  })
  const words = () => [...document.querySelectorAll("[data-ex8-card]")].map(c => c.textContent)
  act(() => (document.querySelector("[data-ex8-deck] button") as HTMLButtonElement).click())
  expect(words()).toEqual(["いちご", "みかん", "りんご"])
  act(() => {
    document.querySelectorAll("[data-ex8-card]")[1]!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))
  })
  const placed = instance.address()
  expect(stagePlacesOf(placed)[0]!.states).toEqual({ "ex8:order": "sorted" })
  // applying a location without an order returns to the written order, and the selected card stays
  act(() => instance.locate(withStagePlaces(placed, [{ ...stagePlacesOf(placed)[0]!, states: {} }])))
  expect(words()).toEqual(["みかん", "りんご", "いちご"])
  expect(document.querySelectorAll("[data-ex8-card]")[1]!.getAttribute("data-picked")).toBe("true")
  act(() => instance.locate(placed))
  expect(words()).toEqual(["いちご", "みかん", "りんご"])
})
