// Checks the extension point of the definition object with ex6 and ex7: the crate of ex7 answers the method "ex6:weight" that ex6-spec added to the shape extension point, and
// the action of ex6 looks it up in the catalog and uses it. ex6 and ex7 are built together, so only this test reads the code of ex6 (ex6/ui)

import { expect, test } from "bun:test"
import { act } from "@testing-library/react"
import EX6_UI from "ex6/ui"
import { addPageIn, createBookIn, pagesOf } from "matomezu"
import { BUILTIN_CONTROL_CENTER, BUILTIN_UI, createMatomezu, openedIn } from "matomezu/testing"
import EX7_UI from "../ui"

test("the page weight of ex6 adds up the weights that the crates of ex7 answered through ex6:weight", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX6_UI, EX7_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // Show the first book in the window (if there is no book, open the book screen of a stage that opens nothing)
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  act(() => {
    expect(createBookIn(instance, "s1", { title: "置き場" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex7:yard", title: "p1" })).toBe(true)
  })
  const page = pagesOf(instance.state.getState().books[book]!)[0]!.id
  act(() => {
    for (const [x, load] of [
      [40, 3],
      [200, 4],
    ] as const)
      expect(
        instance.actions.perform(
          "@matomezu/paper:item-place",
          { item: "ex7:crate", at: { x, y: 40 }, props: { load } },
          { page },
        ),
      ).toMatchObject({ ok: true })
  })
  expect(instance.actions.perform("ex6:page-weight", {}, { page })).toMatchObject({ ok: true, result: { weight: 7 } })
})
