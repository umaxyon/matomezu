import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { addPageIn, createBookIn, pagesOf, WRITTEN } from "matomezu"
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
import EX2_UI from "../ui"

afterEach(cleanup)

const make = () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX2_UI],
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

// Create and open a flow book, and add one page
const flow = (instance: ReturnType<typeof make>) => {
  act(() => {
    expect(createBookIn(instance, "s1", { title: "フロー" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex2:flow", title: "p1" })).toBe(true)
  })
  const page = () => pagesOf(instance.state.getState().books[book]!)[0]!
  return { on: { book }, page }
}

test("place the decision diamond and a built-in box in a flow book, connect them with a line, change the added setting, and draw with the built-in paper presentation", () => {
  const instance = make()
  const { on, page } = flow(instance)
  // Place a built-in box and add one text block (or the refusal if it cannot be added)
  const placeWithBlock = (item: "@matomezu/box:shape-box", x: number, text: string) => {
    const on = { page: page().id }
    const placed = instance.actions.perform("@matomezu/paper:item-place", { item, at: { x, y: 40 } }, on)
    if (!placed.ok) return placed
    const box = (placed.result as { item: string }).item
    const added = instance.actions.perform(
      "@matomezu/box:block-add" as never,
      { box, props: { text } } as never,
      on as never,
    )
    return added.ok ? placed : added
  }
  const place = (item: "ex2:diamond" | "@matomezu/box:shape-box", x: number, caption: string) => {
    let r: ReturnType<typeof instance.actions.perform> | undefined
    act(() => {
      // The text of the built-in box is a block; the diamond uses a caption
      r =
        item === "ex2:diamond"
          ? instance.actions.perform(
              "@matomezu/paper:item-place",
              { item, at: { x, y: 40 }, props: { caption } },
              { page: page().id },
            )
          : placeWithBlock(item, x, caption)
    })
    expect(r).toMatchObject({ ok: true })
    return (r as { result: { item: string } }).result.item
  }
  const d = place("ex2:diamond", 40, "判断")
  const b = place("@matomezu/box:shape-box", 300, "処理")
  act(() => {
    expect(
      instance.actions.perform("@matomezu/line:line-connect", { from: d, to: b }, { page: page().id }),
    ).toMatchObject({
      ok: true,
    })
    expect(
      instance.actions.perform(
        "@matomezu/base:pages-update",
        { pages: "all", settings: { "ex2:flow-direction": "right" } },
        on,
      ),
    ).toMatchObject({
      ok: true,
    })
  })
  expect(page()).toMatchObject({ type: "ex2:flow", settings: { "ex2:flow-direction": "right" } })
  expect(page().items).toHaveLength(3)
  expect(document.querySelector("[data-ex2-diamond]")?.textContent).toBe("判断")
})

test("answer a decision with its own action; refuse for an item that is not a decision diamond", () => {
  const instance = make()
  const { page } = flow(instance)
  act(() => {
    instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "ex2:diamond", at: { x: 40, y: 40 } },
      { page: page().id },
    )
    instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/box:shape-box", at: { x: 300, y: 40 } },
      { page: page().id },
    )
  })
  const [d, b] = page().items!.map(i => i.id)
  act(() => {
    expect(instance.actions.perform("ex2:diamond-answer", { item: d!, answer: "yes" }, { page: page().id })).toEqual({
      ok: true,
      result: {},
    })
  })
  expect(page().items![0]!.props).toMatchObject({ answer: "yes" })
  expect(document.querySelector("[data-ex2-diamond]")?.getAttribute("data-ex2-diamond")).toBe("yes")
  expect(instance.actions.perform("ex2:diamond-answer", { item: b!, answer: "no" }, { page: page().id })).toMatchObject(
    {
      ok: false,
      reason: "refused",
    },
  )
})

test("place with the add dialog and answer with the edit dialog (add passes the setting values to the way of placing given by the opener; edit performs the action with usePerform and reads the current answer with useItem and the page name with usePageById)", () => {
  const instance = make()
  const { page } = flow(instance)
  // The way of placing is given by the opener (the paper). Here it places directly with the setting values it receives
  const place = (props: object) =>
    instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "ex2:diamond", at: { x: 40, y: 40 }, props } as never,
      {
        page: page().id,
      },
    ).ok
      ? WRITTEN
      : ("@matomezu/paper:Does not fit on the paper" as never)
  act(() => instance.actions.openDialog("s1", "ex2:diamond-add", { page: page().id, place }))
  const add = screen.getByRole("dialog", { name: "判断の追加" })
  fireEvent.change(add.querySelector("input")!, { target: { value: "続ける？" } })
  fireEvent.click(screen.getByRole("button", { name: "追加" }))
  expect(screen.queryByRole("dialog")).toBeNull()
  const item = page().items![0]!
  expect(item.props).toMatchObject({ caption: "続ける？" })
  act(() =>
    instance.actions.openDialog("s1", "ex2:diamond-edit", { page: page().id, item: item.id, update: () => WRITTEN }),
  )
  expect(document.querySelector("[data-ex2-page]")?.textContent).toBe("p1")
  expect(screen.getByRole("button", { name: "いいえ" }).getAttribute("aria-pressed")).toBe("false")
  fireEvent.click(screen.getByRole("button", { name: "いいえ" }))
  expect(page().items![0]!.props).toMatchObject({ answer: "no" })
  expect(screen.queryByRole("dialog")).toBeNull()
  // When reopened, the button of the current answer looks pressed
  act(() =>
    instance.actions.openDialog("s1", "ex2:diamond-edit", { page: page().id, item: item.id, update: () => WRITTEN }),
  )
  expect(screen.getByRole("button", { name: "いいえ" }).getAttribute("aria-pressed")).toBe("true")
  expect(screen.getByRole("button", { name: "はい" }).getAttribute("aria-pressed")).toBe("false")
})

test("the decision diamond cannot be placed in a book of a built-in type (drawing) that does not select it", () => {
  const instance = make()
  act(() => {
    createBookIn(instance, "s1", { title: "図面" })
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    addPageIn(instance, "s1", { type: "@matomezu/drawing:drawing", title: "p1" })
  })
  const page = pagesOf(instance.state.getState().books[book]!)[0]!
  const r = instance.actions.perform(
    "@matomezu/paper:item-place",
    { item: "ex2:diamond", at: { x: 0, y: 0 } },
    { page: page.id },
  )
  expect(r).toMatchObject({ ok: false, reason: "refused" })
})

test("the kite shape built by passing art to the base helper can be placed and drawn on a drawing, but not on a flowchart", () => {
  const instance = make()
  expect(instance.catalog.core.pageTypes.get("@matomezu/drawing:drawing")?.items.allowed).toContain("ex2:shape-kite")
  expect(instance.catalog.core.pageTypes.get("@matomezu/flowchart:flowchart")?.items.allowed).not.toContain(
    "ex2:shape-kite",
  )
  act(() => {
    createBookIn(instance, "s1", { title: "図面" })
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    addPageIn(instance, "s1", { type: "@matomezu/drawing:drawing", title: "p1" })
  })
  const page = pagesOf(instance.state.getState().books[book]!)[0]!
  let r: ReturnType<typeof instance.actions.perform> | undefined
  act(() => {
    r = instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "ex2:shape-kite", at: { x: 0, y: 0 }, props: { caption: "凧" } },
      { page: page.id },
    )
  })
  expect(r).toMatchObject({ ok: true })
  expect(screen.getByText("凧")).toBeDefined()
})
