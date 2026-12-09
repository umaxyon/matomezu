// 鳥レンジと画面の四角の行き来: 四角を含む一番内の区画の中身に対する割合にし、今の区画の並びで画面の四角に戻す
import { expect, test } from "bun:test"
import {
  boxOfRange,
  chainNamed,
  chainUp,
  innermost,
  type RegionMeasure,
  rangeOfBox,
} from "../../../web/src/plugins/base/stand/bird-range"

// 区画を測った値（中身はスクロールしていなければ見えている大きさ）
const region = (name: string, left: number, top: number, width: number, height: number, more = {}): RegionMeasure => ({
  name,
  left,
  top,
  width,
  height,
  scrollLeft: 0,
  scrollTop: 0,
  scrollWidth: width,
  scrollHeight: height,
  ...more,
})
const OUTER = region("a:outer", 0, 0, 400, 400)
const INNER = region("a:inner", 100, 100, 200, 100, { scrollHeight: 400 })
const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })

test.each([
  [
    "外の区画だけが含む",
    box(10, 20, 50, 60),
    [OUTER, INNER],
    { regions: ["a:outer"], x: 0.025, y: 0.05, w: 0.1, h: 0.1 },
  ],
  [
    "入れ子なら一番内の区画の中身に対して",
    box(120, 110, 220, 150),
    [OUTER, INNER],
    { regions: ["a:outer", "a:inner"], x: 0.1, y: 0.025, w: 0.5, h: 0.1 },
  ],
  [
    "スクロールした分は中身の位置に足す",
    box(120, 110, 220, 150),
    [OUTER, { ...INNER, scrollTop: 200 }],
    { regions: ["a:outer", "a:inner"], x: 0.1, y: 0.525, w: 0.5, h: 0.1 },
  ],
  ["どの区画にも入らなければ無し", box(390, 390, 420, 420), [OUTER, INNER], undefined],
] as const)("%s", (_name, b, chain, expected) => {
  const range = rangeOfBox(b, chain)
  if (expected === undefined) return expect(range).toBeUndefined()
  expect(range?.regions).toEqual([...expected.regions])
  for (const k of ["x", "y", "w", "h"] as const) expect(range?.[k]).toBeCloseTo(expected[k])
  // 測ったときと同じ並びで戻すと、元の四角
  const back = boxOfRange(range!, chain.slice(0, expected.regions.length))
  for (const k of ["left", "top", "right", "bottom"] as const) expect(back?.[k]).toBeCloseTo(b[k])
})

test("戻すときにスクロールしていれば、中身と一緒に動いた所、名前の並びが合わなければ無し", () => {
  const range = rangeOfBox(box(120, 110, 220, 150), [OUTER, INNER])!
  expect(boxOfRange(range, [OUTER, { ...INNER, scrollTop: 50 }])).toEqual(box(120, 60, 220, 100))
  expect(boxOfRange(range, [OUTER])).toBeUndefined()
  expect(boxOfRange(range, [OUTER, { ...INNER, name: "a:other" }])).toBeUndefined()
})

// 描いている区画の木: 画面 a を名乗る区画の中に、中身の区画 rows
type Node = { name: string; about?: { kind: "screen" | "dialog"; id: string }; parent?: Node }
const screenA: Node = { name: "screen:a", about: { kind: "screen", id: "a" } }
const rows: Node = { name: "x:rows", parent: screenA }

test("一番内の区画から、画面を名乗る区画までたどる。名乗る区画に着かなければ無し", () => {
  expect(innermost([screenA, rows])).toBe(rows)
  expect(chainUp(rows)).toEqual({ about: { kind: "screen", id: "a" }, chain: [screenA, rows] })
  expect(chainUp({ name: "x:loose" })).toBeUndefined()
})

test("同じ名前の並びが 1 つだけ描かれていれば、その連なり。2 つ描かれていれば無し", () => {
  expect(chainNamed([screenA, rows], ["screen:a", "x:rows"])).toEqual([screenA, rows])
  expect(chainNamed([screenA, rows], ["screen:a", "x:other"])).toBeUndefined()
  const again: Node = { name: "screen:a", about: { kind: "screen", id: "a" } }
  const rowsAgain: Node = { name: "x:rows", parent: again }
  expect(chainNamed([screenA, rows, again, rowsAgain], ["screen:a", "x:rows"])).toBeUndefined()
})
