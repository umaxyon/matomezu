// スライドのレイヤーで押した所から始めるドラッグ: 置く・つまみ・線の点・回す・選んで動かす・選びに足す・ドラッグ枠
import { expect, test } from "bun:test"
import type { ItemId, PlacedShape } from "../../../../web/src/plugin-api"
import {
  dragOnPress,
  type Press,
  type PressScene,
  pulledKeep,
  selectedItemOf,
  shownShapes,
  textGripped,
} from "../../../../web/src/plugins/items/slide/layer"
import { resizedRect, roundRect } from "../../../../web/src/plugins/items/slide/rect"
import { CALLOUT, ELLIPSE, STRAIGHT_LINE, TEXT_FRAME } from "../../../../web/src/plugins/items/slide/slide"
import { textFitSize, textFrameLines } from "../../../../web/src/plugins/items/slide/text-fit"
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
  curvePoint: null,
  curveGrip: null,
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

test("選んだ 1 つのつまみは大きさを変え、楕円は縦横を自由に変えられ、文字枠は文字の大きさも変える", () => {
  const grip = { right: true, bottom: true }
  const onEllipse = dragOnPress(CORE_CATALOG, press({ grip }), scene(["a"])).drag
  expect(onEllipse).toMatchObject({ kind: "grip", item: "a", grip, keep: "free", withContent: false })
  const onText = dragOnPress(CORE_CATALOG, press({ grip }), scene(["b"])).drag
  expect(onText).toMatchObject({ kind: "grip", item: "b", text: { id: "b" }, withContent: false })
})

test("縦横を自由に変えられる形の角は、Shift の間だけ元の比を保つ。文字枠と矢印の揃え方は変えない", () => {
  expect(pulledKeep("free", true)).toBe("ratio")
  expect(pulledKeep("free", false)).toBe("free")
  for (const keep of ["ratio", "sum", "across"] as const) expect(pulledKeep(keep, true)).toBe(keep)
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

// 選んだ 1 つの文字枠・吹き出し on の角のつまみ grip を by だけ引いている途中の、描く形
const gripped = (on: PlacedShape, grip: Press["grip"], by: { x: number; y: number }) => {
  const { drag } = dragOnPress(CORE_CATALOG, press({ grip }), scene([], { shapes: [on], chosen: [on], selected: on }))
  if (drag?.kind !== "grip" || !drag.text) throw new Error("no corner drag of text")
  const live = { item: on.id, ...textGripped(CORE_CATALOG, { ...drag, text: drag.text }, by) }
  const [shown] = shownShapes(CORE_CATALOG, [on], null, live)
  return { drag, shown: shown as PlacedShape & { w: number; h: number; props: { text: string; fontSize: number } } }
}
const CORNER = { right: true, bottom: true }
const fitted = (over: Record<string, unknown> = {}, text = "matomezu") => {
  const props = { text, fontSize: 24 }
  return { ...shape("t", TEXT_FRAME.id, props), ...textFitSize(props.text, props, null), ...over } as PlacedShape & {
    w: number
    h: number
  }
}

test("文字枠の角を縦に引いても横に引いても、引いた分だけ字が大きくなり、枠は字に合ったまま", () => {
  const on = fitted()
  // 幅と高さの和の半分だけ引くと 1.5 倍
  const half = (on.w + on.h) / 2
  for (const by of [
    { x: 0, y: half },
    { x: half, y: 0 },
  ]) {
    const { shown } = gripped(on, CORNER, by)
    expect(shown.props.fontSize).toBe(36)
    expect({ w: shown.w, h: shown.h }).toEqual(textFitSize("matomezu", { fontSize: 36 }, null))
  }
  // 1 行の高さだけ縦に引いても、2 倍にはならない
  const little = gripped(on, CORNER, { x: 0, y: on.h }).shown
  expect(little.props.fontSize).toBeGreaterThan(24)
  expect(little.props.fontSize).toBeLessThan(36)
  expect(little.props).not.toHaveProperty("pad") // 箱の無い文字枠には、余白を覚えさせない
})

test("下が空いている文字枠の角は、高さを字に合わせた枠から拡大する。傾けた枠でも左上は動かない", () => {
  const on = fitted()
  const { drag, shown } = gripped({ ...on, h: 200 }, CORNER, { x: on.w, y: on.h })
  expect(drag.rect).toEqual({ x: 10, y: 20, w: on.w, h: on.h })
  expect(shown.props.fontSize).toBe(48)
  expect(shown.h).toBe(textFitSize("matomezu", { fontSize: 48 }, null).h)
  // 90 度傾けた枠: 左上の角は、中心から右へ高さの半分、上へ幅の半分の所
  const turned = { ...on, h: 200, props: { ...on.props, rotation: 90 } } as PlacedShape
  const corner = (r: { x: number; y: number; w: number; h: number }) => [
    r.x + r.w / 2 + r.h / 2,
    r.y + r.h / 2 - r.w / 2,
  ]
  const from = gripped(turned, CORNER, { x: 0, y: 0 }).drag.rect
  const to = gripped(turned, CORNER, { x: -on.h, y: on.w }).shown
  expect(from.h).toBe(on.h)
  expect(to.props.fontSize).toBe(48)
  for (const at of [corner(from), corner(to)]) {
    expect(at[0]).toBeCloseTo(10 + on.w / 2 + 100)
    expect(at[1]).toBeCloseTo(20 + 100 - on.w / 2)
  }
})

test("箱と吹き出しの字のまわりの余白と、字の右と下の空きは、角を引いて字を拡大しても縮めても、引く前の大きさのまま。向かいの角は動かない", () => {
  const text = "ab"
  for (const [id, props, pad] of [
    [TEXT_FRAME.id, { box: { form: "rounded" } }, 12],
    [TEXT_FRAME.id, { box: {}, pad: 20 }, 20], // 前に引いて、余白を覚えている枠
    [CALLOUT.id, {}, 12],
    [CALLOUT.id, { pad: 5 }, 5],
  ] as const) {
    const on = { ...shape("t", id, { text, fontSize: 24, ...props }), h: 90 }
    const blank = (w: number, h: number, fontSize: number) => {
      const fit = textFitSize(text, { box: {}, pad, fontSize }, null)
      return [w - fit.w, h - fit.h]
    }
    const before = blank(on.w ?? 0, on.h ?? 0, 24)
    for (const by of [
      { x: -100, y: -90 }, // 左上の角を外へ: 2 倍
      { x: 38, y: 0 }, // 内へ: 0.8 倍
    ]) {
      const { shown } = gripped(on, { left: true, top: true }, by)
      expect(shown.props as object).toEqual({
        ...on.props,
        fontSize: by.x < 0 ? 48 : 19.2,
        pad,
      })
      const after = blank(shown.w, shown.h, shown.props.fontSize)
      expect(after[0]).toBeCloseTo(before[0]!)
      expect(after[1]).toBeCloseTo(before[1]!)
      expect([shown.x + shown.w, shown.y + shown.h].map(Math.round)).toEqual([on.x + on.w!, on.y + on.h!])
    }
  }
})

test("折り返している文字枠は、角を引いても同じ所で折り返す", () => {
  const text = "折り返している文字枠の字を引いて大きくする"
  const on = fitted({ w: 120 }, text)
  const lines = (w: number, fontSize: number) =>
    textFrameLines(text, { fontSize }, w).map(l => JSON.stringify(l).match(/[ぁ-ん一-龥]+/g))
  const before = lines(120, 24)
  expect(before.length).toBeGreaterThan(2)
  for (const x of [-35, 7, 33, 101, 240]) {
    const { shown } = gripped(on, CORNER, { x, y: 0 })
    expect(lines(roundRect(shown).w, shown.props.fontSize)).toEqual(before)
    expect(shown.h).toBe(textFitSize(text, shown.props, shown.w).h)
  }
})

test("字がはみ出している枠の角を縮めても、字を置ける所は字と同じ倍率で縮み、下限を割らない", () => {
  const on = shape("c", CALLOUT.id, { text: "a\nb\nc\nd\ne", fontSize: 24 })
  const { shown } = gripped(on, CORNER, { x: -56, y: 0 })
  expect(shown.props.fontSize).toBeCloseTo(14.4)
  // 余白と枠の線（上下で 26）の内側が 0.6 倍
  expect(shown.h).toBeCloseTo((on.h! - 26) * 0.6 + 26)
  // 箱を付けただけで、字の高さが足りない枠も、縮めたときに字が消えない
  const boxed = { ...shape("t", TEXT_FRAME.id, { text: "ab", fontSize: 48, box: {} }), w: 300, h: 80 }
  const half = gripped(boxed, CORNER, { x: -190, y: 0 })
  expect(half.shown.props.fontSize).toBe(24)
  expect(half.shown.h).toBeCloseTo(65) // 内側の高さ 30 が 15 に
  const least = gripped(on, CORNER, { x: -500, y: -500 })
  expect(least.drag.min).toBeGreaterThan(0)
  expect(least.shown.h).toBeGreaterThanOrEqual(least.drag.min as number)
  expect(least.shown.w).toBeGreaterThanOrEqual(least.drag.min as number)
  // 箱の余白より狭い枠は、引き始めに広がらない
  const narrow = { ...on, w: 20, h: 60 }
  expect(gripped(narrow, CORNER, { x: 0, y: 0 }).shown.w).toBeCloseTo(20)
})

test("字にぴったりより少し狭い箱の枠は、角を縮めても 1 行のまま", () => {
  const props = { text: "matomezu", fontSize: 24, box: {} }
  const fit = textFitSize(props.text, props, null)
  const on = { ...shape("t", TEXT_FRAME.id, props), w: fit.w - 2, h: fit.h }
  expect(textFrameLines(props.text, props, on.w)).toHaveLength(1)
  for (const x of [-20, -40, -70]) {
    const { shown } = gripped(on, CORNER, { x, y: 0 })
    expect(textFrameLines(props.text, shown.props, shown.w)).toHaveLength(1)
  }
})

test("角を引いて変える字の大きさは、項目が持てる 1〜1000 で止まる", () => {
  const big = { ...shape("t", TEXT_FRAME.id, { text: "a", fontSize: 24, box: {} }), w: 400, h: 300 }
  expect(gripped(big, CORNER, { x: -9000, y: -9000 }).shown.props.fontSize).toBe(1)
  expect(gripped(big, CORNER, { x: 90000, y: 90000 }).shown.props.fontSize).toBe(1000)
})

test("箱のある文字枠と吹き出しの辺のつまみは、枠だけを変える", () => {
  for (const on of [shape("t", TEXT_FRAME.id, { text: "a", box: {} }), shape("c", CALLOUT.id, { text: "a" })]) {
    const grip = { bottom: true }
    const { drag } = dragOnPress(CORE_CATALOG, press({ grip }), scene([], { shapes: [on], chosen: [on], selected: on }))
    if (drag?.kind !== "grip") throw new Error("no grip drag")
    expect(drag.text).toBeUndefined()
    expect(resizedRect(drag.rect, 0, drag.grip, { x: 0, y: 40 }, drag.min, drag.keep)).toMatchObject({ w: 100, h: 80 })
  }
})
