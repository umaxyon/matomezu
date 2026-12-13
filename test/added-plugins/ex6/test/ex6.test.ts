// Built with ex6 alone: if no shape answers "ex6:weight", the page weight is 0 (shapes that do not answer are not counted)

import { expect, test } from "bun:test"
import { act } from "@testing-library/react"
import { addPageIn, createBookIn, pagesOf } from "matomezu"
import { BUILTIN_CONTROL_CENTER, BUILTIN_UI, createMatomezu, openedIn } from "matomezu/testing"
import EX6_UI from "../ui"

test("the weight of a page with no answering shape is 0", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX6_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // Show the first book in the window (if there is no book, open the book screen of a stage that opens nothing)
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  act(() => {
    expect(createBookIn(instance, "s1", { title: "図" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "@matomezu/drawing:drawing", title: "p1" })).toBe(true)
  })
  const page = pagesOf(instance.state.getState().books[book]!)[0]!.id
  act(() => {
    expect(
      instance.actions.perform(
        "@matomezu/paper:item-place",
        { item: "@matomezu/box:shape-nest-box", at: { x: 40, y: 40 } },
        { page },
      ),
    ).toMatchObject({ ok: true })
  })
  expect(instance.actions.perform("ex6:page-weight", {}, { page })).toMatchObject({ ok: true, result: { weight: 0 } })
})
