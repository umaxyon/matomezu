// Checks with ex4 (second connector) that the connector of an added plugin is drawn alongside the built-in line, that its dimming request takes effect, that it disappears when an end disappears, and that assembly still works without the line (that it cannot go in the toolbox is checked in type-checks.ts).

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { addPageIn, connectorsOf, createBookIn, pagesOf } from "matomezu"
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
import { NO_SCENE, useShapeScene } from "matomezu/ui"
import EX4_UI from "../ui"

afterEach(cleanup)

const make = (ex4 = EX4_UI) => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [ex4],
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

interface Page {
  id: string
  items?: { id: string; item: string; from?: string; to?: string }[]
}

// Create and open a map and place three boxes (a and b joined by a relation line, b and c by a built-in line)
const map = (ex4 = EX4_UI) => {
  const instance = make(ex4)
  act(() => {
    expect(createBookIn(instance, "s1", { title: "関係図" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex4:map", title: "p1" })).toBe(true)
  })
  const on = { book }
  const page = () => pagesOf(instance.state.getState().books[book]!)[0] as unknown as Page
  const box = (x: number) => {
    let r: ReturnType<typeof instance.actions.perform> | undefined
    act(() => {
      r = instance.actions.perform(
        "@matomezu/paper:item-place",
        { item: "@matomezu/box:shape-box", at: { x, y: 40 } },
        { page: page().id },
      )
    })
    return (r as { result: { item: string } }).result.item
  }
  const [a, b, c] = [box(40), box(300), box(560)]
  act(() => {
    expect(instance.actions.perform("ex4:relate", { from: a, to: b }, { page: page().id })).toMatchObject({ ok: true })
    expect(
      instance.actions.perform("@matomezu/line:line-connect", { from: b, to: c }, { page: page().id }),
    ).toMatchObject({ ok: true })
  })
  const el = (id: string) => document.querySelector(`[data-item="${id}"]`)!
  return { instance, on, page, a, b, c, el }
}

test("draw a relation line and a built-in line on the same page, and render both", () => {
  const { page, a } = map()
  expect(page().items!.map(i => i.item)).toEqual([
    "@matomezu/box:shape-box",
    "@matomezu/box:shape-box",
    "@matomezu/box:shape-box",
    "ex4:relation",
    "@matomezu/line:connector-line",
  ])
  expect(document.querySelectorAll("[data-ex4-relation]")).toHaveLength(1)
  // A shape gets the circle marks of both connectors (the relation line mark is always shown)
  expect(document.querySelector(`[data-ex4-port="${a}"]`)).not.toBeNull()
})

test("a shape that the relation line view asked to dim is dimmed (ShapeMarks of the outer connector also take effect)", () => {
  const { a, c, el } = map()
  fireEvent.pointerEnter(el(a))
  expect(el(a).querySelector("[data-port]")).not.toBeNull() // hovering shows in the line circle mark
  // Hovering a makes the relation line ask to dim everything except a and b. The inner built-in line view asks for nothing, so c is not dimmed
  expect(el(c).getAttribute("data-look")).toBe("faded")
})

test("the circle mark redraws only when the part selected from the shape state (whether it is a relation line end) changes (not when the hovered shape changes)", () => {
  // Number of times each shape drew the thing that selects and reads the same part as the mark (whether it is a relation line end)
  const drawn = new Map<string, number>()
  const Port = EX4_UI.ui.connectors["ex4:relation"].overlay
  if (!Port) throw new Error("no circle mark for the relation line")
  const Counted = ({ id }: { id: string }) => {
    useShapeScene(
      scene =>
        scene !== NO_SCENE &&
        connectorsOf(scene.page).some(r => r.item === "ex4:relation" && (r.from === id || r.to === id)),
    )
    drawn.set(id, (drawn.get(id) ?? 0) + 1)
    return <Port id={id} />
  }
  const counted = {
    ...EX4_UI,
    ui: { connectors: { "ex4:relation": { ...EX4_UI.ui.connectors["ex4:relation"], overlay: Counted } } },
  }
  const { instance, page, a, b, c, el } = map(counted)
  expect(el(a).querySelector("[data-ex4-related]")).not.toBeNull()
  expect(el(c).querySelector("[data-ex4-related]")).toBeNull()
  drawn.clear()
  act(() => {
    fireEvent.pointerEnter(el(a))
    fireEvent.pointerLeave(el(a))
    fireEvent.pointerEnter(el(c))
  })
  expect([...drawn]).toEqual([])
  // Joining b and c with a relation line redraws only the mark of c, which became an end
  act(() => {
    expect(instance.actions.perform("ex4:relate", { from: b, to: c }, { page: page().id })).toMatchObject({ ok: true })
  })
  expect([...drawn.keys()]).toEqual([c])
  expect(el(c).querySelector("[data-ex4-related]")).not.toBeNull()
})

test("a shape gets one set of connect handles, however many connectors can be drawn from it", () => {
  const { a, el } = map()
  fireEvent.pointerEnter(el(a))
  expect([...el(a).querySelectorAll("[data-port]")].map(e => e.getAttribute("data-port"))).toEqual(["t", "r", "b", "l"])
})

test("a relation line between shapes its connects does not join is refused wherever it comes from (its action, pasting)", () => {
  const { instance, page, a, b } = map()
  let heading = ""
  act(() => {
    const r = instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/box:shape-heading", at: { x: 40, y: 300 } },
      { page: page().id },
    )
    heading = (r as { result: { item: string } }).result.item
  })
  expect(instance.actions.perform("ex4:relate", { from: a, to: heading }, { page: page().id })).toMatchObject({
    ok: false,
  })
  const items = page().items!
  const paste = (to: string) =>
    instance.actions.perform(
      "@matomezu/paper:item-paste",
      {
        shapes: items.filter(i => i.id === a || i.id === to) as never,
        connectors: [{ id: "r", item: "ex4:relation", from: a, to, props: {} }],
      },
      { page: page().id },
    )
  act(() => {
    expect(paste(heading)).toMatchObject({ ok: false })
    expect(paste(b)).toMatchObject({ ok: true })
  })
})

test("deleting an end shape also deletes the relation line that lost its end (even if the connector does not write tidy)", () => {
  const { instance, page, a } = map()
  act(() => {
    expect(instance.actions.perform("@matomezu/paper:item-remove", { items: [a] }, { page: page().id })).toMatchObject({
      ok: true,
    })
  })
  expect(page().items!.filter(i => i.item === "ex4:relation")).toEqual([])
})

test("assembly works with the default UI mapping even when the built-in line (and the drawing and flowchart that select it) is removed", () => {
  const plugins = BUILTIN_UI.filter(
    ui => !["@matomezu/line", "@matomezu/drawing", "@matomezu/flowchart"].includes(ui.id),
  )
  const instance = createMatomezu({ plugins, controlCenter: BUILTIN_CONTROL_CENTER, partial: true })
  // Show the first book in the window (if there is none, open the book screen of a stage that opens nothing)
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  expect(() =>
    render(
      <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
        <WindowRoot />
      </MatomezuProvider>,
    ),
  ).not.toThrow()
})
