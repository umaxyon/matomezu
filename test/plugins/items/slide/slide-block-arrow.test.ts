// 矢印（plugins/items/slide の slide-block-arrow）: 長さを省けば字に合わせ、入らない字は切れたと AI に知らせる・矢じりの付け方・
// 引いて置く向き・上下の辺で真ん中の線を留めて太さを変える・選んだときの出し方
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { createBookIn, slideAiTruncated } from "../../../../web/src/plugins/base"
import { SLIDE_PLACE } from "../../../../web/src/plugins/items/slide/actions"
import { arrowFitLength, arrowOutline, arrowTextArea } from "../../../../web/src/plugins/items/slide/block-arrow"
import { centerOf, resizedRect } from "../../../../web/src/plugins/items/slide/rect"
import {
  ALONG_AXIS,
  BLOCK_ARROW,
  handlePointsOf,
  NOT_PLACED_ALONG,
  placedAlong,
  selectionRuleOf,
} from "../../../../web/src/plugins/items/slide/slide"
import { createMatomezu } from "../../../../web/src/store/create"
import { sequence } from "../../../support"

const ARROW = BLOCK_ARROW.id

function setup() {
  const instance = createMatomezu({ plugins: BUILTIN, controlCenter: BUILTIN_CONTROL_CENTER, newId: sequence() })
  createBookIn(instance, "s1", {
    into: HOME_ID,
    title: "スライド",
    page: { type: "@matomezu/slide-page:slide", title: "1", into: { newBinder: "スライド" } },
  })
  const book = Object.keys(instance.state.getState().books).at(-1) as string
  const pageNow = () =>
    pagesOf(instance.state.getState().books[book]!)[0] as { id: string; slide?: Record<string, unknown>[] }
  const page = pageNow().id
  const place = (args: object) =>
    (instance.actions as unknown as { perform(id: string, a: object, on: object): { ok: boolean } }).perform(
      SLIDE_PLACE.id,
      { item: ARROW, at: { x: 10, y: 20 }, ...args },
      { page },
    ).ok
  return {
    place,
    slide: () => pageNow().slide ?? [],
    truncated: () => slideAiTruncated(instance.catalog.core, pageNow() as never),
  }
}

test("長さを省いて置けば字に合わせた長さで、字は切れない。短く書けば切れたと AI に知らせ、要る長さを添える", () => {
  const s = setup()
  expect(s.place({ props: { text: "売上が伸びる", rotation: 90 } })).toBe(true)
  const [fit] = s.slide()
  expect(fit?.w).toBe(arrowFitLength("売上が伸びる", 48))
  expect((fit?.props as { rotation?: number } | undefined)?.rotation).toBe(90)
  expect(s.truncated()).toEqual([])
  expect(s.place({ w: 60, props: { text: "とても長い字を矢印の中に書く" } })).toBe(true)
  const [cut] = s.truncated()
  expect(cut?.parts).toEqual(["text"])
})

test("両端に矢じりを付けると、字の入る胴が矢じり 1 つ分短くなり、字に合わせた長さも伸びる", () => {
  const size = { w: 200, h: 48 }
  expect(arrowTextArea(size, "tip").w - arrowTextArea(size, "both").w).toBe(24)
  expect(arrowTextArea(size, "base").x).toBeGreaterThan(arrowTextArea(size, "tip").x)
  expect(arrowFitLength("a", 48, "both") - arrowFitLength("a", 48, "tip")).toBe(24)
  // 外形の点: 先だけは 7 点、両端は 10 点、根元だけは 7 点
  const count = (heads: "tip" | "base" | "both") => {
    const o = arrowOutline(size, heads)
    return o.kind === "polygon" ? o.points.length : 0
  }
  expect([count("tip"), count("base"), count("both")]).toEqual([7, 7, 10])
})

test("引いて置けば引いた向きに回し、押しただけなら右向きで既定の大きさ。引いて置くのは矢印だけ", () => {
  expect(placedAlong(ARROW, { x: 10, y: 10 }, { x: 10, y: 10 }, false, 24)).toEqual({
    rect: { x: 10, y: 10, w: 160, h: 48 },
    rotation: 0,
  })
  const up = placedAlong(ARROW, { x: 100, y: 200 }, { x: 100, y: 100 }, true, 24)
  if (up === NOT_PLACED_ALONG) throw new Error("矢印は引いて置く")
  expect(up.rotation).toBe(270)
  expect(up.rect.w).toBe(100)
  expect(centerOf(up.rect)).toEqual({ x: 100, y: 150 })
  expect(placedAlong("@matomezu/slide:slide-rectangle", { x: 0, y: 0 }, { x: 9, y: 9 }, true, 8)).toBe(NOT_PLACED_ALONG)
})

test("選んだ矢印は、上下の辺のつまみと根元・先の点だけで、回すつまみは無く、バーは角度の数字", () => {
  expect(selectionRuleOf(ARROW)).toEqual({ grips: "height", angle: "number", turnGrip: false, squarable: false })
  expect(handlePointsOf(ARROW, {})).toEqual({
    points: [
      { x: 0, y: 0.5 },
      { x: 1, y: 0.5 },
    ],
    reframe: ALONG_AXIS,
  })
})

test("上下の辺で太さを変えると、真ん中の線を留めて両側に広がり、下限で止まる（回した枠でも）", () => {
  const rect = { x: 0, y: 0, w: 200, h: 40 }
  const wider = resizedRect(rect, 0, { top: true }, { x: 0, y: -10 }, 16, "across")
  expect(wider).toEqual({ x: 0, y: -10, w: 200, h: 60 })
  const thin = resizedRect(rect, 0, { bottom: true }, { x: 0, y: -100 }, 16, "across")
  expect(thin).toEqual({ x: 0, y: 12, w: 200, h: 16 })
  // 90 度回した枠の下の辺は紙の左。左へ引くと太くなり、真ん中は動かない
  const turned = resizedRect(rect, 90, { bottom: true }, { x: -10, y: 0 }, 16, "across")
  expect(Math.round(turned.h)).toBe(60)
  expect(centerOf(turned)).toEqual(centerOf(rect))
})
