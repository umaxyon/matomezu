// スライドのレイヤーで押した所から始めるドラッグ: 置く・つまみ・線の点・回す・選んで動かす・選びに足す・ドラッグ枠
import { expect, test } from "bun:test"
import type { ItemId, PlacedShape } from "../../../../web/src/plugin-api"
import { dragOnPress, type Press, type PressScene } from "../../../../web/src/plugins/items/slide/layer"
import { ELLIPSE, STRAIGHT_LINE, TEXT_FRAME } from "../../../../web/src/plugins/items/slide/slide"
import { CORE_CATALOG } from "../../../support"

const shape = (id: string, item: string, props: Record<string, unknown> = {}): PlacedShape =>
  ({ id, item, x: 10, y: 20, w: 100, h: 40, props }) as PlacedShape
const A = shape("a", ELLIPSE.id)
const B = shape("b", TEXT_FRAME.id, { text: "" })
const L = shape("l", STRAIGHT_LINE.id)
const ALL = { put: true, moveTo: true, reshape: true, set: true }

const press = (over: Partial<Press> = {}): Press => ({
  pointer: 1,
  at: { x: 50, y: 30 },
  placeAt: { x: 40, y: 25 },
  grip: null,
  figure: false,
  point: null,
  rotate: false,
  item: null,
  groupEdge: false,
  additive: false,
  ...over,
})
const scene = (selection: readonly string[], over: Partial<PressScene> = {}): PressScene => {
  const shapes = [A, B, L]
  const chosen = shapes.filter(s => selection.includes(s.id))
  return {
    placing: null,
    shapes,
    selection,
    chosen,
    selected: chosen.length === 1 && selection.length === 1 ? chosen[0] : undefined,
    can: ALL,
    ...over,
  }
}

test("置こうとしている間は、置き始める点からなぞる。置けなければ何もしない", () => {
  const placing = ELLIPSE.id as ItemId
  expect(dragOnPress(CORE_CATALOG, press({ item: "a" }), scene([], { placing }))).toEqual({
    drag: { kind: "draw", pointer: 1, item: placing, start: { x: 40, y: 25 } },
  })
  expect(dragOnPress(CORE_CATALOG, press(), scene([], { placing, can: { ...ALL, put: false } }))).toEqual({
    drag: null,
  })
})

test("選んだ 1 つのつまみは大きさを変え、楕円は角で縦横をそろえられ、文字枠は文字の大きさも変える", () => {
  const grip = { right: true, bottom: true }
  const onEllipse = dragOnPress(CORE_CATALOG, press({ grip }), scene(["a"])).drag
  expect(onEllipse).toMatchObject({ kind: "grip", item: "a", grip, keep: "square", withContent: false })
  const onText = dragOnPress(CORE_CATALOG, press({ grip }), scene(["b"])).drag
  expect(onText).toMatchObject({ kind: "grip", item: "b", keep: "free", withContent: true })
})

test("つまみ・線の点・回すつまみは、押せるコマンドが無ければ、その下の物の押しになる", () => {
  const noReshape = scene(["a"], { can: { ...ALL, reshape: false } })
  expect(dragOnPress(CORE_CATALOG, press({ grip: {}, item: "a" }), noReshape).drag).toMatchObject({ kind: "move" })
  const noSet = scene(["l"], { can: { ...ALL, set: false } })
  expect(dragOnPress(CORE_CATALOG, press({ point: 1, item: "l" }), noSet).drag).toMatchObject({ kind: "move" })
  expect(dragOnPress(CORE_CATALOG, press({ rotate: true }), noSet)).toEqual({
    drag: { kind: "dragFrame", pointer: 1, start: { x: 50, y: 30 }, base: [] },
    select: [],
  })
})

test("線の点はその番号の点を動かし、回すつまみは枠の中心で回す", () => {
  expect(dragOnPress(CORE_CATALOG, press({ point: 1 }), scene(["l"])).drag).toMatchObject({
    kind: "point",
    item: "l",
    index: 1,
  })
  expect(dragOnPress(CORE_CATALOG, press({ rotate: true }), scene(["a"])).drag).toMatchObject({
    kind: "rotate",
    item: "a",
    center: { x: 60, y: 40 },
    rotation: 0,
  })
})

test("選んでいないアイテムを押すと、それだけを選んで動かす。選んでいる物を押すと、選んだ物を一緒に動かす", () => {
  expect(dragOnPress(CORE_CATALOG, press({ item: "a" }), scene(["b"]))).toMatchObject({
    drag: { kind: "move", items: [{ id: "a" }], click: "a" },
    select: ["a"],
  })
  const together = dragOnPress(CORE_CATALOG, press({ item: "b" }), scene(["a", "b"]))
  expect(together.select).toBeUndefined()
  expect(together.drag).toMatchObject({ kind: "move", items: [{ id: "a" }, { id: "b" }], click: "b" })
})

test("全体の縁を押すと、選んだ物を一緒に動かす。動かせなければ選ぶだけ", () => {
  expect(dragOnPress(CORE_CATALOG, press({ groupEdge: true }), scene(["a", "l"])).drag).toMatchObject({
    kind: "move",
    items: [{ id: "a" }, { id: "l" }],
    click: "l",
  })
  expect(dragOnPress(CORE_CATALOG, press({ item: "a" }), scene(["b"], { can: { ...ALL, moveTo: false } }))).toEqual({
    drag: null,
    select: ["a"],
  })
})

test("選びに足す押しは、アイテムを選びに足すか外し、何も無い所からは今の選びに足すドラッグ枠", () => {
  expect(dragOnPress(CORE_CATALOG, press({ item: "a", additive: true }), scene(["b"]))).toEqual({
    drag: null,
    select: ["b", "a"],
  })
  expect(dragOnPress(CORE_CATALOG, press({ item: "b", additive: true }), scene(["a", "b"]))).toEqual({
    drag: null,
    select: ["a"],
  })
  expect(dragOnPress(CORE_CATALOG, press({ additive: true }), scene(["b"]))).toEqual({
    drag: { kind: "dragFrame", pointer: 1, start: { x: 50, y: 30 }, base: ["b"] },
  })
})
