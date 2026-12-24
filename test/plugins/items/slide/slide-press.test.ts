// スライドのレイヤーで押した所から始めるドラッグ: 置く・つまみ・線の点・回す・選んで動かす・選びに足す・ドラッグ枠
import { expect, test } from "bun:test"
import type { ItemId, PlacedShape } from "../../../../web/src/plugin-api"
import {
  dragOnPress,
  type Press,
  type PressScene,
  selectedItemOf,
  shownShapes,
} from "../../../../web/src/plugins/items/slide/layer"
import { resizedRect } from "../../../../web/src/plugins/items/slide/rect"
import { CALLOUT, ELLIPSE, STRAIGHT_LINE, TEXT_FRAME } from "../../../../web/src/plugins/items/slide/slide"
import { textFitSize } from "../../../../web/src/plugins/items/slide/text-fit"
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
  expect(onText).toMatchObject({ kind: "grip", item: "b", keep: "sum", withContent: true })
})

test("箱の無い文字枠は角のつまみだけを出し、箱のある文字枠・吹き出し・楕円は辺のつまみも出す", () => {
  const stretch = (s: PlacedShape) => selectedItemOf(CORE_CATALOG, s)?.stretch
  expect(stretch(B)).toBe("ratio")
  const both = stretch(A)
  expect(both).not.toBe("ratio")
  expect(stretch(shape("b", TEXT_FRAME.id, { text: "", box: {} }))).toBe(both)
  expect(stretch(shape("c", CALLOUT.id, { text: "" }))).toBe(both)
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

// 選んだ 1 つ on のつまみ grip を by だけ引いている途中の、描く形
const gripped = (on: PlacedShape, grip: Press["grip"], by: { x: number; y: number }) => {
  const { drag } = dragOnPress(CORE_CATALOG, press({ grip }), scene([], { shapes: [on], chosen: [on], selected: on }))
  if (drag?.kind !== "grip") throw new Error("no grip drag")
  const rect = resizedRect(drag.rect, drag.rotation, drag.grip, by, drag.min, drag.keep)
  const [shown] = shownShapes(CORE_CATALOG, [on], null, { item: on.id, rect, withContent: drag.withContent })
  return { drag, shown: shown as PlacedShape & { w: number; h: number; props: { text: string; fontSize: number } } }
}
const CORNER = { right: true, bottom: true }
const fitted = (over: Record<string, unknown> = {}) => {
  const props = { text: "matomezu", fontSize: 24 }
  return { ...shape("t", TEXT_FRAME.id, props), ...textFitSize(props.text, props, null), ...over } as PlacedShape & {
    w: number
    h: number
  }
}

test("文字枠の角を縦に引いても横に引いても、引いた分だけ字が大きくなり、枠は字に合ったまま", () => {
  const on = fitted()
  // 幅と高さの和の半分だけ引くと 1.5 倍
  const half = (on.w + on.h) / 2
  const down = gripped(on, CORNER, { x: 0, y: half }).shown
  const across = gripped(on, CORNER, { x: half, y: 0 }).shown
  for (const to of [down, across]) {
    expect(to.w).toBeCloseTo(on.w * 1.5)
    expect(to.h).toBeCloseTo(on.h * 1.5)
    expect(to.props.fontSize).toBe(36)
  }
  // 1 行の高さだけ縦に引いても、2 倍にはならない
  const little = gripped(on, CORNER, { x: 0, y: on.h }).shown
  expect(little.props.fontSize).toBeGreaterThan(24)
  expect(little.props.fontSize).toBeLessThan(36)
  expect(Math.abs(down.h - textFitSize(down.props.text, down.props, down.w).h)).toBeLessThanOrEqual(1)
})

test("下が空いている文字枠の角は、高さを字に合わせた枠から拡大する。傾けた枠でも左上は動かない", () => {
  const on = fitted()
  const { drag, shown } = gripped({ ...on, h: 200 }, CORNER, { x: on.w, y: on.h })
  expect(drag.rect).toEqual({ x: 10, y: 20, w: on.w, h: on.h })
  expect([shown.h, shown.props.fontSize]).toEqual([on.h * 2, 48])
  // 90 度傾けた枠: 左上の角は、中心から右へ高さの半分、上へ幅の半分の所
  const turned = { ...on, h: 200, props: { ...on.props, rotation: 90 } } as PlacedShape
  const from = gripped(turned, CORNER, { x: 0, y: 0 }).drag.rect
  expect(from.h).toBe(on.h)
  expect(from.x + from.w / 2 + from.h / 2).toBeCloseTo(10 + on.w / 2 + 100)
  expect(from.y + from.h / 2 - from.w / 2).toBeCloseTo(20 + 100 - on.w / 2)
})

test("箱のある文字枠と吹き出しの角は、余白ごと同じ倍率で拡大する。辺のつまみは枠だけを変える", () => {
  const props = { text: "a", fontSize: 24 }
  for (const on of [shape("t", TEXT_FRAME.id, { ...props, box: {} }), shape("c", CALLOUT.id, props)]) {
    const { shown } = gripped(on, CORNER, { x: 100, y: 40 })
    expect([shown.w, shown.h, shown.props.fontSize]).toEqual([200, 80, 48])
    const { drag } = gripped(on, { bottom: true }, { x: 0, y: 40 })
    expect(resizedRect(drag.rect, 0, drag.grip, { x: 0, y: 40 }, drag.min, drag.keep)).toMatchObject({ w: 100, h: 80 })
  }
})
