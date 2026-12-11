// 線の端を形の中身（接点パート）と決まった点（ports.points）につなぐ（items/line/part-ends.ts と、drawn.ts・placed.ts の使う所）
import { expect, test } from "bun:test"
import type { PortArea } from "../../../../web/src/plugins/base"
import { drawLines } from "../../../../web/src/plugins/items/line/drawn"
import { dropPart, endAtOf, partPoint } from "../../../../web/src/plugins/items/line/part-ends"
import { type PlacedLine, tidyLines } from "../../../../web/src/plugins/items/line/placed"
import { perimeterAt } from "../../../../web/src/plugins/items/line/route-ends"

// 行が 2 つある箱 a（帯は y 130..146 と 146..162）と、その右と左の箱
const box: PortArea = {
  x: 100,
  y: 100,
  w: 120,
  h: 80,
  parts: [
    { id: "r1", y: 130, h: 16 },
    { id: "r2", y: 146, h: 16 },
  ],
}
const areas = new Map<string, PortArea>([
  ["a", box],
  ["right", { x: 400, y: 300, w: 80, h: 40 }],
  ["left", { x: -200, y: 0, w: 80, h: 40 }],
])
const line = (id: string, from: string, to: string, props: PlacedLine["props"] = {}): PlacedLine => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props,
})

test("行の端は、相手の中心がある側の縁の、行の帯の真ん中に付く", () => {
  expect(partPoint(box, "r2", areas.get("right")!)).toEqual({ x: 220, y: 154 })
  expect(partPoint(box, "r2", areas.get("left")!)).toEqual({ x: 100, y: 154 })
})

test("行につないだ線は、その行の高さで箱を出る（相手が下にあっても上下の縁へは回らない）", () => {
  const [l] = drawLines([line("l", "a", "right", { exitPart: "r1" })], areas, true)
  expect(l!.points[0]).toEqual({ x: 220, y: 138 })
})

test("決まった点を持つ形の端は、その点のどれかに寄る（行を指さない端）", () => {
  const points = [
    { x: 160, y: 100 },
    { x: 160, y: 180 },
    { x: 100, y: 112 },
    { x: 220, y: 112 },
  ]
  const at = endAtOf({ ...box, points }, undefined, null, areas.get("right")!)
  expect(at).toBe(perimeterAt(box, { x: 220, y: 112 }))
})

test("行の帯に落とした点はその行を指す。縁から外れた点は、つまみのゆとりの中だけ行のまま", () => {
  expect(dropPart(areas, "a", { x: 150, y: 150 })).toBe("r2")
  expect(dropPart(areas, "a", { x: 150, y: 120 })).toBeUndefined()
  expect(dropPart(areas, "a", { x: 226, y: 135 })).toBeUndefined()
  expect(dropPart(areas, "a", { x: 226, y: 135 }, 12)).toBe("r1")
})

test("行が無くなった線は、並べ直しで行の指定を外して箱の端に戻る（線は消えない）", () => {
  const gone = new Map([...areas, ["a", { ...box, parts: [box.parts![0]!] }]])
  const [kept] = tidyLines([line("l", "right", "a", { enterPart: "r2" })], gone, true)
  expect(kept!.props.enterPart).toBeUndefined()
  const [same] = tidyLines([line("l", "right", "a", { enterPart: "r1" })], gone, true)
  expect(same!.props.enterPart).toBe("r1")
})
