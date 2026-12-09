// 線の点・吹き出しの尾の先と項目の変換（items/slide/slide.ts）: 項目から出した点を項目に戻すと、同じ物に戻る
import { expect, test } from "bun:test"
import { fractionIn, pointsOnPaper } from "../../../../web/src/plugins/items/slide/rect"
import {
  CALLOUT,
  CALLOUT_TAIL,
  FREE_LINE,
  handlePointsOf,
  KEEP_FRAME,
  linePointsOf,
  linePropsOf,
  movedHandleProps,
  movedLineProps,
  STRAIGHT_LINE,
} from "../../../../web/src/plugins/items/slide/slide"

test("直線: 項目が無ければ枠の左上から右下、あれば from・to。点から項目に戻せる", () => {
  expect(linePointsOf(STRAIGHT_LINE.id, {})).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ])
  const props = { from: { x: 0.1, y: 0.2 }, to: { x: 0.9, y: 0.4 } }
  expect(linePropsOf(STRAIGHT_LINE.id, linePointsOf(STRAIGHT_LINE.id, props))).toEqual(props)
})

test("自由な線: 点の並びをそのまま出し、そのまま項目に戻せる。線でない種類は点が無い", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 0.5, y: 1 },
    { x: 1, y: 0 },
  ]
  expect(linePropsOf(FREE_LINE.id, linePointsOf(FREE_LINE.id, { points }))).toEqual({ points })
  expect(linePointsOf("other:item", { points })).toEqual([])
})

test("点を動かしたときの項目は、点と一緒に角度を外す", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ]
  expect(movedLineProps(STRAIGHT_LINE.id, points)).toEqual({
    from: points[0],
    to: points[1],
    rotation: null,
  })
})

test("吹き出しの尾の先はつまみの点で、動かしても枠は変えず、つまみの範囲（-2〜3）に収める", () => {
  const props = { text: "a" }
  expect(handlePointsOf(CALLOUT.id, props)).toEqual({ points: [CALLOUT_TAIL], reframe: KEEP_FRAME })
  expect(handlePointsOf(CALLOUT.id, { ...props, tail: { x: 2, y: 0.5 } }).points).toEqual([{ x: 2, y: 0.5 }])
  expect(movedHandleProps(CALLOUT.id, [{ x: 5, y: -0.3333333 }])).toEqual({ tail: { x: 3, y: -0.333 } })
  // 線は枠を点に合わせ直す
  expect(handlePointsOf(STRAIGHT_LINE.id, {}).reframe).not.toBe(KEEP_FRAME)
  // 枠の中の割合と紙の上の点は行き来できる（回した枠でも）
  const rect = { x: 10, y: 20, w: 100, h: 50 }
  const [on] = pointsOnPaper(rect, 30, [{ x: 1.5, y: -0.5 }])
  const back = fractionIn(rect, 30, on ?? { x: 0, y: 0 })
  expect([Math.round(back.x * 1000) / 1000, Math.round(back.y * 1000) / 1000]).toEqual([1.5, -0.5])
})
