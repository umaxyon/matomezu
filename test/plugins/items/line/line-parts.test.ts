// 線の端を形の中身（接点パート）と決まった点（ports.points）につなぐ（items/line/part-ends.ts と、drawn.ts・placed.ts の使う所）

import { expect, test } from "bun:test"
import type { PortArea } from "../../../../web/src/plugins/base"
import { drawLines, newLineCache } from "../../../../web/src/plugins/items/line/drawn"
import { dropPart, endAtOf, partPoint } from "../../../../web/src/plugins/items/line/part-ends"
import { tidyLines } from "../../../../web/src/plugins/items/line/placed"
import { perimeterAt } from "../../../../web/src/plugins/items/line/route-ends"
import { line } from "./line"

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

// クラスの箱のように、左右の点が見出しの高さにある形
const classBox = (x: number, y: number): PortArea => ({
  x,
  y,
  w: 120,
  h: 80,
  points: [
    { x: x + 60, y },
    { x: x + 60, y: y + 80 },
    { x, y: y + 12 },
    { x: x + 120, y: y + 12 },
  ],
})
const ends = (d: { points: { x: number; y: number }[] }) => ({ exit: d.points[0]!, enter: d.points.at(-1)! })

test("同じ行へ入る 2 本と、同じ行から出る 2 本は、どれもその行の端のまま", () => {
  const rects = new Map<string, PortArea>([
    ["a", box],
    ["p", { x: 400, y: 100, w: 80, h: 40 }],
    ["q", { x: 400, y: 300, w: 80, h: 40 }],
  ])
  const at = { x: 220, y: 138 }
  const into = [line("l1", "p", "a", { enterPart: "r1" }), line("l2", "q", "a", { enterPart: "r1" })]
  for (const d of drawLines(into, rects, true)) expect(ends(d).enter).toEqual(at)
  const outOf = [line("l1", "a", "p", { exitPart: "r1" }), line("l2", "a", "q", { exitPart: "r1" })]
  for (const d of drawLines(outOf, rects, true)) expect(ends(d).exit).toEqual(at)
  // 1 本が入り、1 本が出る
  const both = [line("l1", "p", "a", { enterPart: "r1" }), line("l2", "a", "q", { exitPart: "r1" })]
  const cache = newLineCache()
  const drawn = drawLines(both, rects, true, { cache })
  expect(ends(drawn[0]!).enter).toEqual(at)
  expect(ends(drawn[1]!).exit).toEqual(at)
  // 覚えから描いても同じ
  expect(drawLines(both, rects, true, { cache })).toEqual(drawn)
})

test("無くなった行を指す端は、行を書いていない端と同じに散らす", () => {
  const rects = new Map<string, PortArea>([
    ["a", { ...box, parts: [] }],
    ["p", { x: 400, y: 100, w: 80, h: 80 }],
  ])
  const draw = (props: { enterPart?: string }) =>
    drawLines([line("l1", "p", "a", props), line("l2", "p", "a", props)], rects, true).map(d => d.points)
  expect(draw({ enterPart: "gone" })).toEqual(draw({}))
})

test("決まった点を持つ形へ同じ所に入る 2 本は、別々の決まった点に付く", () => {
  const target = classBox(300, 300)
  const rects = new Map<string, PortArea>([
    ["t", target],
    ["p", { x: 480, y: 60, w: 100, h: 60 }],
    ["q", { x: 330, y: 160, w: 100, h: 40 }],
  ])
  const cache = newLineCache()
  const lines = [line("l1", "p", "t"), line("l2", "q", "t")]
  const drawn = drawLines(lines, rects, true, { cache })
  const [e1, e2] = drawn.map(d => ends(d).enter)
  expect([e1, e2]).toContainEqual({ x: 360, y: 300 })
  expect([e1, e2]).toContainEqual({ x: 420, y: 312 })
  expect(drawLines(lines, rects, true, { cache })).toEqual(drawn)
})

test("決まった点を持つ形どうしの逆向きの 2 本は、両端とも別々の決まった点に付く", () => {
  const a = classBox(100, 100)
  const b = classBox(400, 100)
  const rects = new Map<string, PortArea>([
    ["a", a],
    ["b", b],
  ])
  const [l1, l2] = drawLines([line("l1", "a", "b"), line("l2", "b", "a")], rects, true).map(ends)
  for (const p of [l1!.exit, l2!.enter]) expect(a.points).toContainEqual(p)
  for (const p of [l1!.enter, l2!.exit]) expect(b.points).toContainEqual(p)
  expect(l1!.exit).not.toEqual(l2!.enter)
  expect(l1!.enter).not.toEqual(l2!.exit)
})

test("決まった点の無い辺へは回さない", () => {
  // 左右にだけ点がある 2 つの形。逆向きの線は、上下でなく反対の側の点へ回る
  const sides = (x: number): PortArea => {
    const c = classBox(x, 100)
    return { ...c, points: c.points!.slice(2) }
  }
  const rects = new Map<string, PortArea>([
    ["a", sides(100)],
    ["b", sides(400)],
  ])
  const [, back] = drawLines([line("l1", "a", "b"), line("l2", "b", "a")], rects, true).map(ends)
  expect(back).toEqual({ exit: { x: 520, y: 112 }, enter: { x: 100, y: 112 } })
})
