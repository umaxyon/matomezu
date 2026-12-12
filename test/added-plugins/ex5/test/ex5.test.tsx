// Checks, with ex5 (a shape with no text whose content field is not `children`), the `theme` setting with its own meaning, the width of a shape without text, and a content field that is not `children` (the type of `themeProp` is in type-checks.ts)

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import { addPageIn, createBookIn, nextItemId, pagesOf } from "matomezu"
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
import EX5_UI from "../ui"

afterEach(cleanup)

interface Page {
  id: string
  items?: { id: string; item: string; w?: number; tiles?: { id: string }[] }[]
}

const shelf = () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX5_UI],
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
    expect(createBookIn(instance, "s1", { title: "棚" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex5:shelf", title: "p1" })).toBe(true)
  })
  const on = { book }
  const page = () => pagesOf(instance.state.getState().books[book]!)[0] as unknown as Page
  const place = (props: { theme?: "warm" | "cool"; caption?: string }, w?: number) => {
    let r: ReturnType<typeof instance.actions.perform> | undefined
    act(() => {
      r = instance.actions.perform(
        "@matomezu/paper:item-place",
        { item: "ex5:tiles", at: { x: 40, y: 40 }, w, props },
        { page: page().id },
      )
    })
    return r!
  }
  return { instance, on, page, place }
}

test("Placing a tile and adding a card puts it in the content field tiles", () => {
  const { instance, page, place } = shelf()
  const item = (place({}) as { result: { item: string } }).result.item
  act(() => {
    for (const color of ["#ff0000", "#00ff00"])
      expect(instance.actions.perform("ex5:tile-add", { item, color }, { page: page().id })).toMatchObject({ ok: true })
  })
  expect(page().items![0]!.tiles).toHaveLength(2)
  // theme keys owned by the plugin can also be read as `--tiles-fill` on the tile element
  expect(document.querySelector<HTMLElement>("[data-item]")?.style.getPropertyValue("--tiles-fill")).not.toBe("")
})

test("own permission step: when a page has 6 cards, adding cards to that page is refused and the id of the step that refused is returned", () => {
  const { instance, page, place } = shelf()
  const item = (place({}) as { result: { item: string } }).result.item
  const add = () => instance.actions.perform("ex5:tile-add", { item, color: "#ff0000" }, { page: page().id })
  act(() => {
    for (let i = 0; i < 6; i++) expect(add()).toMatchObject({ ok: true })
    expect(add()).toEqual({ ok: false, reason: "denied", permission: "ex5:tile-limit" })
  })
  expect(page().items![0]!.tiles).toHaveLength(6)
})

test("the view's content receives the cards of the content field tiles (even though it is not children)", () => {
  const { instance, page, place } = shelf()
  const item = (place({}) as { result: { item: string } }).result.item
  act(() => {
    instance.actions.perform("ex5:tile-add", { item, color: "#ff0000" }, { page: page().id })
  })
  expect(document.querySelector("[data-ex5-tiles]")?.getAttribute("data-ex5-tiles")).toBe("1")
  // the shape view also receives the stage's zoom
  expect(document.querySelector("[data-ex5-tiles]")?.getAttribute("data-ex5-zoom")).toBe("1")
})

test("a shape with its own `theme` setting (color tone of the cards) can be placed", () => {
  const { place } = shelf()
  expect(place({ theme: "cool" })).toMatchObject({ ok: true })
})

test("a shape without text keeps its width when the caption setting changes", () => {
  const { instance, page, place } = shelf()
  const item = (place({ caption: "a" }, 100) as { result: { item: string } }).result.item
  act(() => {
    expect(
      instance.actions.perform(
        "@matomezu/paper:item-update",
        { item, props: { caption: "とても長い札の並びの名前" } },
        { page: page().id },
      ),
    ).toMatchObject({ ok: true })
  })
  expect(page().items![0]!.w).toBe(100)
})

test("the id of the next item does not collide with the ids of the cards in the content field tiles", () => {
  const { instance, on, page, place } = shelf()
  const item = (place({}) as { result: { item: string } }).result.item
  let tile = ""
  act(() => {
    const r = instance.actions.perform("ex5:tile-add", { item, color: "#ff0000" }, { page: page().id })
    tile = (r as { result: { tile: string } }).result.tile
  })
  const ids = new Set<string>()
  for (let k = 0; k < 20; k++) ids.add(nextItemId(pagesOf(instance.state.getState().books[on.book]!)[0]!, () => tile))
  expect(ids.has(tile)).toBe(false)
})

test("own tool set: the tools of the shelf page cycle in the order select, sort, hand, and the tool switch button shows the name and icon of the sort tool", () => {
  const { instance } = shelf()
  const tools = [1, 2, 3].map(() => {
    act(() => {
      instance.actions.command("s1", "@matomezu/base:tool-next")
    })
    return document.querySelector("[data-stage='s1']")?.getAttribute("data-tool")
  })
  expect(tools).toEqual(["ex5:sort", "@matomezu/base:hand", "@matomezu/base:select"])
  act(() => {
    instance.actions.command("s1", "@matomezu/base:tool-next")
  })
  expect(document.querySelector("button[aria-label='仕分けツール'] svg")).not.toBeNull()
})
