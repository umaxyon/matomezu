// 鳥レンジと画面の四角の行き来: 四角を含む一番内の区画の中身に対する割合にし、今の区画の並びで画面の四角に戻す
import { expect, test } from "bun:test"
import { NO_CONTENT } from "../../../web/src/core/annotation"
import {
  boxOfRange,
  chainNamed,
  chainUp,
  innermost,
  type RegionMeasure,
  rangeOfBox,
  type ScreenNamed,
  sameContent,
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
type Node = { name: string; screen?: ScreenNamed; parent?: Node }
const SCREEN_A: ScreenNamed = { about: { kind: "screen", id: "a" }, content: { kind: "folder", id: "f1" } }
const screenA: Node = { name: "screen:a", screen: SCREEN_A }
const rows: Node = { name: "x:rows", parent: screenA }

test("一番内の区画から、画面を名乗る区画までたどる。名乗る区画に着かなければ無し", () => {
  expect(innermost([screenA, rows])).toBe(rows)
  expect(chainUp(rows)).toEqual({ screen: SCREEN_A, chain: [screenA, rows] })
  expect(chainUp({ name: "x:loose" })).toBeUndefined()
})

const named = (regions: [string, ...string[]], content: ScreenNamed["content"] = SCREEN_A.content) => ({
  regions,
  content,
})

test("同じ名前の並びで同じ中身を出している連なりが 1 つだけ描かれていれば、その連なり。中身が違うか、2 つ描かれていれば無し", () => {
  expect(chainNamed([screenA, rows], named(["screen:a", "x:rows"]))).toEqual([screenA, rows])
  expect(chainNamed([screenA, rows], named(["screen:a", "x:other"]))).toBeUndefined()
  expect(chainNamed([screenA, rows], named(["screen:a", "x:rows"], { kind: "folder", id: "f2" }))).toBeUndefined()
  expect(chainNamed([screenA, rows], named(["screen:a", "x:rows"], NO_CONTENT))).toBeUndefined()
  const again: Node = { name: "screen:a", screen: SCREEN_A }
  const rowsAgain: Node = { name: "x:rows", parent: again }
  expect(chainNamed([screenA, rows, again, rowsAgain], named(["screen:a", "x:rows"]))).toBeUndefined()
})

test.each([
  ["中身を持たないどうし", NO_CONTENT, NO_CONTENT, true],
  ["同じ物", { kind: "folder", id: "f1" }, { kind: "folder", id: "f1" }, true],
  ["id が違う", { kind: "folder", id: "f1" }, { kind: "folder", id: "f2" }, false],
  ["kind が違う", { kind: "folder", id: "f1" }, { kind: "book", id: "f1" }, false],
  ["片方だけ中身を持たない", NO_CONTENT, { kind: "folder", id: "f1" }, false],
  ["同じページの同じ item", { kind: "item", id: "i1", page: "p1" }, { kind: "item", id: "i1", page: "p1" }, true],
  ["ページが違う item", { kind: "item", id: "i1", page: "p1" }, { kind: "item", id: "i1", page: "p2" }, false],
] as const)("鳥レンジ表示対象を比べる: %s", (_name, a, b, same) => {
  expect(sameContent(a, b)).toBe(same)
})
