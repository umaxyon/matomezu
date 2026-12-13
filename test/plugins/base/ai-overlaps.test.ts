// AI に見せる、重なった物（base/ai-look/overlaps.ts の itemAiOverlaps）: 種類を添えて答える。判定の場合分けは clashes.test.ts
import { expect, test } from "bun:test"
import { itemAiOverlaps } from "../../../web/src/plugins/base"
import { NEST_BOX } from "../../boxes"
import { DRAWING, testPage } from "../../lineup"
import { CORE_CATALOG } from "../../support"

const SHAPE = "@matomezu/shape:shape-rounded"
const CAT = "@matomezu/art:shape-cat"
const LINE = "@matomezu/line:connector-line"
const shape = (id: string, x: number, y: number, w = 80, h = 40) => ({ id, item: SHAPE, x, y, w, h, props: {} })
const line = (id: string, from: string, to: string, props: object = {}) => ({ id, item: LINE, from, to, props })
const overlapsOf = (items: object[]) =>
  itemAiOverlaps(CORE_CATALOG, testPage(DRAWING, "p", { title: "p", items } as never) as never)

test("線が形を横切る所と、その線のキャプションの札がかぶる所を答える。両端の形とその先祖（線ごと中に在る箱）は数えない", () => {
  expect(
    overlapsOf([
      shape("a", 0, 100),
      shape("m", 200, 100),
      shape("b", 400, 100),
      line("l", "a", "b", { route: "straight", caption: "とおる" }),
    ]),
  ).toEqual([
    { kind: "crosses-shape", id: "l", over: "m", at: { x: 200, y: 120, w: 80, h: 0 } },
    { kind: "text-over", id: "l", part: "caption", over: "m", at: { x: 218.5, y: 111.6, w: 43, h: 16.9 } },
  ])
  const nest = { id: "x", item: NEST_BOX, x: 0, y: 0, w: 400, h: 200, props: {}, blocks: [] }
  const inside = [shape("a", 20, 60), shape("b", 300, 60)]
  expect(
    overlapsOf([
      { ...nest, shapes: inside },
      shape("o", 600, 60),
      line("l", "a", "o", { route: "straight", caption: "そと" }),
    ]),
  ).toEqual([
    { kind: "crosses-shape", id: "l", over: "b", at: { x: 300, y: 80, w: 80, h: 0 } },
    { kind: "text-over", id: "l", part: "caption", over: "b", at: { x: 334, y: 71.6, w: 32, h: 16.9 } },
  ])
})

test("2 本の線が同じ所を走る所は 1 組を 1 件にし、短くかすめるだけなら数えない", () => {
  const shapes = [shape("a", 0, 0), shape("b", 300, 0), shape("c", 600, 0)]
  const pinned = { exitAt: 0.375, enterAt: 0.875 }
  expect(overlapsOf([...shapes, line("l", "a", "b", pinned), line("k", "a", "c", pinned)])).toEqual([
    { kind: "same-run", id: "l", over: "k", at: { x: 80, y: 20, w: 24, h: 0 } },
  ])
  // 端を散らした 2 本は、同じ所を走らない（k は b を横切るだけ）
  expect(
    overlapsOf([...shapes, line("l", "a", "b", { route: "straight" }), line("k", "a", "c", { route: "straight" })]),
  ).toEqual([{ kind: "crosses-shape", id: "k", over: "b", at: { x: 300, y: 20, w: 80, h: 0 } }])
})

test("形どうしの重なりは 1 組を 1 件にし、かぶった所にシェイプのキャプションがあればその名前を添える（シェイプの枠は字に合わせて狭まる）。箱とその中の形は数えない", () => {
  const cat = { id: "c", item: CAT, x: 300, y: 0, w: 80, props: { caption: "ねこのなまえ" } }
  expect(overlapsOf([shape("a", 0, 0), shape("b", 60, 20), cat, shape("d", 300, 60)])).toEqual([
    { kind: "shapes", id: "a", over: "b", at: { x: 60, y: 20, w: 20, h: 20 } },
    { kind: "shapes", id: "c", part: "caption", over: "d", at: { x: 300, y: 60, w: 73, h: 32 } },
  ])
  const nest = {
    id: "x",
    item: NEST_BOX,
    x: 0,
    y: 0,
    w: 400,
    h: 200,
    props: {},
    blocks: [],
    shapes: [shape("a", 20, 60)],
  }
  expect(overlapsOf([nest])).toEqual([])
})

test("線のキャプションの札が、ほかの線とほかの札にかぶる所を答える（札どうしは 1 組を 1 件）", () => {
  // 上下に近い 2 本の横の線の札（真ん中どうしがかぶる）と、2 つの札を縦に貫く線 v
  const items = [
    shape("a", 0, 0),
    shape("b", 400, 0),
    shape("c", 0, 12),
    shape("d", 400, 12),
    shape("e", 200, -200),
    shape("f", 200, 300),
    line("l", "a", "b", { route: "straight", caption: "うえ" }),
    line("k", "c", "d", { route: "straight", caption: "した" }),
    line("v", "e", "f", { route: "straight" }),
  ]
  const captions = overlapsOf(items)
    .filter(o => o.part === "caption")
    .map(o => [o.id, o.over, o.overPart ?? ""])
  expect(captions).toEqual([
    ["l", "k", "caption"],
    ["l", "v", ""],
    ["k", "v", ""],
  ])
})
