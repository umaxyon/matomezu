// Curve finish, undo, and delete of a selected point
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { NO_PLACING } from "../../../../web/src/core/stage"
import { screenOf } from "../../../../web/src/core/window"
import { SLIDE_PLACE } from "../../../../web/src/plugins/items/slide/actions"
import { SLIDE_CURVE_FINISH, SLIDE_CURVE_UNDO, SLIDE_DELETE } from "../../../../web/src/plugins/items/slide/commands"
import { CURVE_DRAW, CURVE_POINT_PICK } from "../../../../web/src/plugins/items/slide/curve-draw"
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../../../lineup"
import { newStore } from "../../../support"

const CURVE = "@matomezu/slide:slide-curve"
const ELLIPSE = "@matomezu/slide:slide-ellipse"

const slideBook = () =>
  testBook("b1", "スライド", [
    testBinder(
      "b1-slides",
      "スライド",
      SLIDE,
      withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), []),
    ),
  ])

function setup() {
  const store = newStore({ books: [slideBook()] })
  const slide = () => pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []
  return { store, slide }
}

test("finishing a curve places it on the page where it was drawn", () => {
  const { store, slide } = setup()
  store.setPluginState(CURVE_DRAW.id, "s1", {
    page: "p1",
    points: [
      { at: { x: 40, y: 50 }, kind: "corner" },
      { at: { x: 140, y: 80 }, kind: "corner" },
    ],
    join: "open",
  })
  expect(store.actions.command("s1", SLIDE_CURVE_FINISH.id)).toBe(true)
  expect(slide()).toHaveLength(1)
  expect(slide()[0]?.item).toBe(CURVE)
})

test("undoing a curve point keeps the drawing and does not place", () => {
  const { store, slide } = setup()
  store.setPluginState(CURVE_DRAW.id, "s1", {
    page: "p1",
    points: [
      { at: { x: 40, y: 50 }, kind: "corner" },
      { at: { x: 140, y: 80 }, kind: "corner" },
    ],
    join: "open",
  })
  expect(store.actions.command("s1", SLIDE_CURVE_UNDO.id)).toBe(true)
  expect(slide()).toHaveLength(0)
  expect(store.state.getState().pluginValues.stages.s1?.[CURVE_DRAW.id]).toMatchObject({
    points: [{ at: { x: 40, y: 50 } }],
  })
})

test("finishing a curve after another tool is chosen does not drop that tool", () => {
  const { store } = setup()
  store.actions.togglePlacing("s1", ELLIPSE)
  store.setPluginState(CURVE_DRAW.id, "s1", {
    page: "p1",
    points: [
      { at: { x: 40, y: 50 }, kind: "corner" },
      { at: { x: 140, y: 80 }, kind: "corner" },
    ],
    join: "open",
  })
  expect(store.actions.command("s1", SLIDE_CURVE_FINISH.id)).toBe(true)
  expect(screenOf(store.state.getState().window).stages[0]!.placing).toMatchObject({ item: ELLIPSE })
})

test("Delete removes the selected curve when no point is picked, even after the curve is selected again", () => {
  const { store, slide } = setup()
  store.actions.perform(
    SLIDE_PLACE.id,
    {
      item: CURVE,
      at: { x: 20, y: 20 },
      w: 100,
      h: 40,
      props: {
        points: [
          { x: 0, y: 0, kind: "corner" },
          { x: 0.5, y: 1, kind: "corner" },
          { x: 1, y: 0, kind: "corner" },
        ],
      },
    },
    { page: "p1" },
  )
  const id = slide()[0]!.id
  store.actions.select("s1", [id])
  store.setPluginState(CURVE_POINT_PICK.id, "s1", { item: id, index: 1, count: 3 })
  store.actions.select("s1", [])
  store.actions.select("s1", [id])
  store.setPluginState(CURVE_POINT_PICK.id, "s1", undefined)
  expect(store.actions.command("s1", SLIDE_DELETE.id)).toBe(true)
  expect(slide()).toHaveLength(0)
})

test("Delete removes the picked point and keeps the curve selected", () => {
  const { store, slide } = setup()
  store.actions.perform(
    SLIDE_PLACE.id,
    {
      item: CURVE,
      at: { x: 20, y: 20 },
      w: 100,
      h: 40,
      props: {
        points: [
          { x: 0, y: 0, kind: "corner" },
          { x: 0.5, y: 1, kind: "corner" },
          { x: 1, y: 0, kind: "corner" },
        ],
      },
    },
    { page: "p1" },
  )
  const id = slide()[0]!.id
  store.actions.select("s1", [id])
  store.setPluginState(CURVE_POINT_PICK.id, "s1", { item: id, index: 1, count: 3 })
  expect(store.actions.command("s1", SLIDE_DELETE.id)).toBe(true)
  expect(slide()).toHaveLength(1)
  expect((slide()[0] as { props: { points: unknown[] } }).props.points).toHaveLength(2)
  expect(screenOf(store.state.getState().window).stages[0]!.selection).toEqual([id])
})

test("Delete removes the whole curve when the picked point count is stale", () => {
  const { store, slide } = setup()
  store.actions.perform(
    SLIDE_PLACE.id,
    {
      item: CURVE,
      at: { x: 20, y: 20 },
      w: 100,
      h: 40,
      props: {
        points: [
          { x: 0, y: 0, kind: "corner" },
          { x: 0.5, y: 1, kind: "corner" },
          { x: 1, y: 0, kind: "corner" },
        ],
      },
    },
    { page: "p1" },
  )
  const id = slide()[0]!.id
  store.actions.select("s1", [id])
  store.setPluginState(CURVE_POINT_PICK.id, "s1", { item: id, index: 1, count: 4 })
  expect(store.actions.command("s1", SLIDE_DELETE.id)).toBe(true)
  expect(slide()).toHaveLength(0)
})

test("a refused finish keeps the drawing", () => {
  const { store, slide } = setup()
  store.actions.togglePlacing("s1", CURVE)
  store.setPluginState(CURVE_DRAW.id, "s1", {
    page: "p1",
    points: Array.from({ length: 201 }, (_, i) => ({ at: { x: i, y: 10 }, kind: "corner" as const })),
    join: "open",
  })
  store.actions.command("s1", SLIDE_CURVE_FINISH.id)
  expect(slide()).toHaveLength(0)
  const kept = store.state.getState().pluginValues.stages.s1?.[CURVE_DRAW.id]
  expect(kept).toMatchObject({
    points: expect.any(Array),
  })
  expect((kept as { points: unknown[] }).points).toHaveLength(201)
  expect(screenOf(store.state.getState().window).stages[0]!.placing).not.toBe(NO_PLACING)
})
