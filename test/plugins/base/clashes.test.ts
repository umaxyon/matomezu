// 描いた物どうしのかぶり（base/place/clashes.ts の clashesOf）のうち、線の通り方の物: 線が形の縁を走る・線が両端の形の文字の在る所を通る・線どうしが同じ所を走る・交わる
import { expect, test } from "bun:test"
import { clashesIn, clashesOf } from "../../../web/src/plugins/base/place/clashes"
import { NEST_BOX } from "../../boxes"
import { DRAWING, testPage } from "../../lineup"
import { CORE_CATALOG } from "../../support"

const SHAPE = "@matomezu/shape:shape-rounded"
const LINE = "@matomezu/line:connector-line"
const shape = (id: string, x: number, y: number, w = 80, h = 40) => ({ id, item: SHAPE, x, y, w, h, props: {} })
const line = (id: string, from: string, to: string, props: object = {}) => ({ id, item: LINE, from, to, props })
const kindsOf = (items: object[]) =>
  clashesOf(CORE_CATALOG, testPage(DRAWING, "p", { title: "p", items } as never) as never).map(c => [
    c.kind,
    c.id,
    c.over,
    c.overPart ?? "",
  ])

test("線が、端でない形の縁から 6 以内を 24 以上続けて走れば縁を走るとし、離れているか短ければ数えない", () => {
  const ends = [shape("a", 0, 0), shape("b", 400, 0)]
  const straight = line("l", "a", "b", { route: "straight" })
  // 線は y=20。m の上の縁は 25（5 離れて 100 走る）
  expect(kindsOf([...ends, shape("m", 150, 25, 100, 40), straight])).toEqual([["edge-run", "l", "m", ""]])
  // 縁が 8 離れている
  expect(kindsOf([...ends, shape("m", 150, 28, 100, 40), straight])).toEqual([])
  // 走る長さが 20
  expect(kindsOf([...ends, shape("m", 150, 25, 20, 40), straight])).toEqual([])
})

test("線が、端の形を中に持つ箱の見出しの上を通れば、その所の名前を添えて数える。見出しを避けて入る線は数えない", () => {
  const nest = (inside: object[]) => ({
    id: "x",
    item: NEST_BOX,
    x: 0,
    y: 200,
    w: 300,
    h: 200,
    props: {},
    blocks: [{ id: "h", text: "**みだし**", align: "center" }],
    shapes: inside,
  })
  // o の真下の a へまっすぐ下りる線は、箱の上の真ん中の見出しを通る
  expect(
    kindsOf([nest([shape("a", 110, 80)]), shape("o", 110, 0), line("l", "o", "a", { route: "straight" })]),
  ).toEqual([["over-end-text", "l", "x", "h"]])
  // 横から入る線は見出しを通らない
  expect(
    kindsOf([nest([shape("a", 110, 80)]), shape("o", 500, 280), line("l", "o", "a", { route: "straight" })]),
  ).toEqual([])
})

test("並ぶ 2 本の線は、隔たりが 2 までなら同じ所を走ると数え、3 なら数えない", () => {
  const path = (id: string, y: number) => ({
    id,
    points: [
      { x: 0, y },
      { x: 100, y },
    ],
    parts: [],
    shownLines: [],
    ends: new Set<string>(),
    enclosing: new Set<string>(),
  })
  const kinds = (gap: number) => clashesIn({ bodies: [], paths: [path("l", 0), path("k", gap)] }).map(c => c.kind)
  expect(kinds(2)).toEqual(["same-run"])
  expect(kinds(3)).toEqual([])
})

test("2 本の線が途中で交われば 1 組を 1 件にし、端で触れるだけなら数えない", () => {
  const corners = [shape("a", 0, 0), shape("b", 400, 300), shape("c", 0, 300), shape("d", 400, 0)]
  expect(
    kindsOf([...corners, line("l", "a", "b", { route: "straight" }), line("k", "c", "d", { route: "straight" })]),
  ).toEqual([["crosses-line", "l", "k", ""]])
  expect(
    kindsOf([...corners, line("l", "a", "b", { route: "straight" }), line("k", "a", "d", { route: "straight" })]),
  ).toEqual([])
})
