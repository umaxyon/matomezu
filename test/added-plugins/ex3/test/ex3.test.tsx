import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { addPageIn, createBookIn, pagesOf } from "matomezu"
import {
  BUILTIN_CONTROL_CENTER,
  BUILTIN_UI,
  createMatomezu,
  DEFAULT_LAYOUT,
  MatomezuProvider,
  openedIn,
  placeAdded,
  WindowRoot,
} from "matomezu/testing"
import EX3_UI from "../ui"

afterEach(cleanup)

// Can be assembled with ex3 alone (works without the other examples)
const make = () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX3_UI],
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

const board = (instance: ReturnType<typeof make>) => {
  act(() => {
    expect(createBookIn(instance, "s1", { title: "ボード" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex3:board", title: "p1" })).toBe(true)
  })
  const page = () => pagesOf(instance.state.getState().books[book]!)[0]!
  return { on: { book }, page }
}

test("a board starts with its own paper (square), a star and a built-in list can be placed and connected with a line, and the grid setting can be changed", () => {
  const instance = make()
  const { on, page } = board(instance)
  expect(page().paper).toBe("ex3:square")
  act(() => {
    instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "ex3:star", at: { x: 40, y: 40 }, props: { caption: "目標", points: 6 } },
      { page: page().id },
    )
    instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/list:shape-list", at: { x: 300, y: 40 } },
      { page: page().id },
    )
  })
  const [s, l] = page().items!.map(i => i.id)
  act(() => {
    expect(
      instance.actions.perform("@matomezu/line:line-connect", { from: s!, to: l! }, { page: page().id }),
    ).toMatchObject({
      ok: true,
    })
    expect(
      instance.actions.perform(
        "@matomezu/base:pages-update",
        { pages: "all", settings: { "ex3:board-grid": true } },
        on,
      ),
    ).toMatchObject({
      ok: true,
    })
  })
  expect(page()).toMatchObject({ settings: { "ex3:board-grid": true } })
  expect(document.querySelector("[data-ex3-star]")?.getAttribute("data-ex3-star")).toBe("6")
})

test("the default theme is mint, and the button that asked to be placed applies mint to the page of the open book", () => {
  const instance = make()
  act(() => {
    createBookIn(instance, "s1", { title: "図面", page: { type: "@matomezu/drawing:drawing" } })
  })
  const book = (openedIn(instance) as { book: string }).book
  fireEvent.click(screen.getByRole("button", { name: "ミントにする" }))
  expect(pagesOf(instance.state.getState().books[book]!)[0]).toMatchObject({
    settings: { "@matomezu/base:page-theme": "ex3:mint" },
  })
})

test("the user can choose the brought-in skin in settings", () => {
  const instance = make()
  act(() => {
    const values = { "@matomezu/base:skin": "ex3:night" }
    expect(instance.actions.perform("@matomezu/base:settings-set", { values })).toMatchObject({ ok: true })
  })
  expect(document.documentElement.dataset.skin).toBe("ex3:night")
})
