// 線の点・吹き出しの尾の先と項目の変換（items/slide の各定義に書いた item-rules.ts のふるまい）: 項目から出した点を項目に戻すと、同じ物に戻る
import { expect, test } from "bun:test"
import {
  ALONG_AXIS,
  AXIS_ENDS,
  handlePointsOf,
  KEEP_FRAME,
  type LinePointRule,
  linePointsOf,
  lineRuleOf,
  movedHandleProps,
  movedLineProps,
  NOT_LINE,
} from "../../../../web/src/plugins/items/slide/item-rules"
import { CALLOUT_TAIL } from "../../../../web/src/plugins/items/slide/props"
import { fractionIn, pointsOnPaper } from "../../../../web/src/plugins/items/slide/rect"
import { CALLOUT, FREE_LINE, STRAIGHT_LINE } from "../../../../web/src/plugins/items/slide/slide"
import { CORE_CATALOG } from "../../../support"

// 種類 item の、定義に書いた線の点の変換
function lineOf(item: string): LinePointRule {
  const rule = lineRuleOf(CORE_CATALOG, item)
  if (rule === NOT_LINE) throw new Error(`${item} は線`)
  return rule
}

// つまみの規則に渡す、選んだ形（枠は 100 × 100）
const subject = (props: Record<string, unknown>) => ({ props, size: { w: 100, h: 100 }, catalog: CORE_CATALOG })

test("直線: 項目が無ければ枠の左上から右下、あれば from・to。点から項目に戻せる", () => {
  expect(linePointsOf(CORE_CATALOG, STRAIGHT_LINE.id, {})).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ])
  const props = { from: { x: 0.1, y: 0.2 }, to: { x: 0.9, y: 0.4 } }
  expect(lineOf(STRAIGHT_LINE.id).props(linePointsOf(CORE_CATALOG, STRAIGHT_LINE.id, props))).toEqual(props)
})

test("自由な線: 点の並びをそのまま出し、そのまま項目に戻せる。線でない種類は点が無い", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 0.5, y: 1 },
    { x: 1, y: 0 },
  ]
  expect(lineOf(FREE_LINE.id).props(linePointsOf(CORE_CATALOG, FREE_LINE.id, { points }))).toEqual({ points })
  expect(linePointsOf(CORE_CATALOG, "other:item", { points })).toEqual([])
})

test("点を動かしたときの項目は、点と一緒に角度を外す", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ]
  expect(movedLineProps(lineOf(STRAIGHT_LINE.id), points)).toEqual({
    from: points[0],
    to: points[1],
    rotation: null,
  })
})

test("吹き出しの尾の先はつまみの点で、動かしても枠は変えず、つまみの範囲（-2〜3）に収める", () => {
  const props = { text: "a" }
  expect(handlePointsOf(CALLOUT.id, subject(props))).toEqual({ points: [CALLOUT_TAIL], reframe: KEEP_FRAME })
  expect(handlePointsOf(CALLOUT.id, subject({ ...props, tail: { x: 2, y: 0.5 } })).points).toEqual([{ x: 2, y: 0.5 }])
  expect(movedHandleProps(CALLOUT.id, [{ x: 5, y: -0.3333333 }], subject({}))).toEqual({ tail: { x: 3, y: -0.333 } })
  // 線は枠を点に合わせ直す
  expect(handlePointsOf(STRAIGHT_LINE.id, subject({})).reframe).not.toBe(KEEP_FRAME)
  // 枠の中の割合と紙の上の点は行き来できる（回した枠でも）
  const rect = { x: 10, y: 20, w: 100, h: 50 }
  const [on] = pointsOnPaper(rect, 30, [{ x: 1.5, y: -0.5 }])
  const back = fractionIn(rect, 30, on ?? { x: 0, y: 0 })
  expect([Math.round(back.x * 1000) / 1000, Math.round(back.y * 1000) / 1000]).toEqual([1.5, -0.5])
})

test("根元と先の点: 動かした端と留めた端を結ぶ向きに枠を回し、幅を 2 点の間の長さにする（高さはそのまま、幅は下限で止める）", () => {
  const frame = { rect: { x: 0, y: 0, w: 100, h: 40 }, rotation: 0 } // 根元 (0, 20)・先 (100, 20)
  const round = (r: { x: number; y: number; w: number; h: number }) =>
    [r.x, r.y, r.w, r.h].map(n => Math.round(n * 100) / 100 + 0)
  // 先を根元の真下へ: 下向き（90 度）、長さ 100
  const down = ALONG_AXIS(frame, AXIS_ENDS, 1, { x: 0, y: 120 }, 8)
  expect(down.rotation).toBe(90)
  expect(round(down.rect)).toEqual([-50, 50, 100, 40])
  const [base, tip] = pointsOnPaper(down.rect, down.rotation, down.points)
  expect([base!.x, base!.y, tip!.x, tip!.y].map(n => Math.round(n) + 0)).toEqual([0, 20, 0, 120])
  // 根元を先の右へ: 左向き（180 度）。先は留まる
  const left = ALONG_AXIS(frame, AXIS_ENDS, 0, { x: 160, y: 20 }, 8)
  expect(left.rotation).toBe(180)
  expect(round(left.rect)).toEqual([100, 0, 60, 40])
  // 上向きは 270 度（0〜360）。下限より短くは縮めない
  const up = ALONG_AXIS(frame, AXIS_ENDS, 1, { x: 0, y: 18 }, 30)
  expect(up.rotation).toBe(270)
  expect(up.rect.w).toBe(30)
})
