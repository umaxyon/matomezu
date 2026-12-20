// 接点ハンドルから引ける相手と、離したときに選ぶつなぐもの（base/connect/connectors.ts）、つなげる相手の種類の決まり（core の connects）

import { expect, test } from "bun:test"
import type { ConnectorItemDef, ShapeItemDef } from "../../../web/src/core/def/item"
import { type ItemPage, pageHolds } from "../../../web/src/core/placed"
import { choicesBetween, DRAWS_CONNECTOR_CHECK, targetsFrom } from "../../../web/src/plugins/base/connect/connectors"
import { LINE } from "../../../web/src/plugins/items/line/line"
import { CORE_CATALOG } from "../../support"

const BOX = "@matomezu/box:shape-nest-box"
const HEADING = "@matomezu/box:shape-heading"
const line = { ...CORE_CATALOG.items.get(LINE.id) } as ConnectorItemDef
// 同じ種類の形だけをつなぐ線と、決まりを書かない線
const same = {
  ...line,
  id: "t:same",
  holds: undefined,
  canDraw: undefined,
  connects: (a, b) => a.id === b.id,
} as ConnectorItemDef
const free = { ...line, id: "t:free", holds: undefined, canDraw: undefined } as ConnectorItemDef
// つなげない形（connectable を持たない）
const alone = { ...CORE_CATALOG.items.get(BOX), id: "t:alone", capabilities: [] } as unknown as ShapeItemDef
const catalog = {
  ...CORE_CATALOG,
  items: new Map([...CORE_CATALOG.items, [same.id, same], [free.id, free], [alone.id, alone]]),
} as typeof CORE_CATALOG

const shape = (id: string, item: string) => ({ id, item, x: 0, y: 0, props: {} })
const joined = (item: string, from: string, to: string) => ({ id: "c", item, from, to, props: {} })
const page = (...lines: object[]) =>
  ({
    kind: "page",
    id: "p1",
    type: "@matomezu/drawing:drawing",
    items: [
      shape("a", BOX),
      shape("b", BOX),
      shape("h", HEADING),
      shape("x", "gone:shape"),
      shape("s", "t:alone"),
      ...lines,
    ],
  }) as unknown as ItemPage

test("引ける相手は、どれかのつなぐもので引ける形（機能台帳に無い形はつなげる物として扱う）", () => {
  expect([...targetsFrom(catalog, page(), [same], "a")]).toEqual(["a", "b", "x"])
  expect([...targetsFrom(catalog, page(), [same, line], "a")].sort()).toEqual(["a", "b", "h", "x"])
})

test("離したときに選ぶ物は、種類でつなげる物の全部。もう引いてある物は、いま引けない物として残す（黙って別の種類を引かない）", () => {
  const at = page(joined(LINE.id, "a", "b"))
  const choices = (to: string, enabled = true) =>
    choicesBetween(
      catalog,
      at,
      [
        { def: line, enabled: true },
        { def: same, enabled },
      ],
      "a",
      to,
    ).map(c => [c.def.id, c.free])
  expect(choices("b")).toEqual([
    [LINE.id, false],
    ["t:same", true],
  ])
  // コマンドを押せない物も、引けない物として残す
  expect(choices("b", false)).toEqual([
    [LINE.id, false],
    ["t:same", false],
  ])
  expect(choices("h")).toEqual([[LINE.id, true]])
})

test("connects に合わない線のあるページは決まりを守らない。書かないつなぐものは、つなげない形につないでも守る", () => {
  expect(pageHolds(catalog, page(joined("t:same", "a", "b")))).toBe(true)
  expect(pageHolds(catalog, page(joined("t:same", "a", "h")))).toBe(false)
  expect(pageHolds(catalog, page(joined("t:same", "a", "x")))).toBe(true)
  expect(pageHolds(catalog, page(joined("t:free", "a", "s")))).toBe(true)
})

test("使われない drawsConnector は warning W047 になる（つなぐものでない・スクリーンから呼ぶ・先のコマンドが名乗っている）", () => {
  const draws = (id: string, drawsConnector: string, from?: "screen") => ({ id: `t:${id}`, drawsConnector, from })
  const commands = [
    draws("ok", LINE.id),
    draws("twice", LINE.id),
    draws("shape", BOX),
    draws("screen", "t:same", "screen"),
  ]
  const found = DRAWS_CONNECTOR_CHECK(catalog as never, [{ id: "t", commands }] as never)
  expect(found.map(w => [w.code, w.params?.id])).toEqual([
    ["W047", "t:twice"],
    ["W047", "t:shape"],
    ["W047", "t:screen"],
  ])
})
