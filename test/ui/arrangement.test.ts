import { expect, test } from "bun:test"
import {
  type ArrangeableEntry,
  arrangedOrder,
  mappingChangesOf,
  withMappingChanges,
} from "../../web/src/ui/arrangement"
import type { LayoutDef } from "../../web/src/ui/layout"

test("利用者の並びのとおりに並べ、並びに無い物は今の並びですぐ前にある物の後ろに入れる（前が無ければ先頭）。並びにだけある物は使わない", () => {
  expect(arrangedOrder(["c", "a", "b"], ["a", "b", "c"])).toEqual(["c", "a", "b"])
  // 足した x は、置いてほしいと書いた a の後ろ（隠した物の後ろでも同じ）
  expect(arrangedOrder(["c", "a", "b"], ["a", "x", "b", "c"])).toEqual(["c", "a", "x", "b"])
  expect(arrangedOrder(["b", "a"], ["y", "a", "b"])).toEqual(["y", "b", "a"])
  expect(arrangedOrder(["gone", "b", "b", "a"], ["a", "b"])).toEqual(["b", "a"])
  expect(arrangedOrder([], ["a", "b"])).toEqual(["a", "b"])
})

test("並びに無い追加プラグインの物は、置いてほしいと書いた所に入れる（書いた物の前・後ろ。書いた物が無ければ並びの隣。どちらも無ければ末尾）", () => {
  const places = new Map([
    ["x", {}],
    ["y", { before: "a" }],
    ["z", { after: "gone" }],
  ])
  expect(arrangedOrder(["c", "a", "b"], ["a", "b", "c", "x"], places)).toEqual(["c", "a", "b", "x"])
  expect(arrangedOrder(["c", "a", "b"], ["y", "a", "b", "c"], places)).toEqual(["c", "y", "a", "b"])
  expect(arrangedOrder(["c", "a", "b"], ["a", "z", "b", "c"], places)).toEqual(["c", "a", "z", "b"])
})

test("設定の値から、形の合う所だけを読む", () => {
  expect(mappingChangesOf(null)).toEqual({})
  expect(mappingChangesOf([1])).toEqual({})
  expect(mappingChangesOf({ s: { order: ["a", 1], hidden: "x" }, t: 3 })).toEqual({ s: { order: ["a"] } })
})

const layout = {
  id: "t",
  slots: { s: ["a", "b", "c"], fixed: ["a", "b"] },
  menus: { m: ["k1", { either: ["k2", "k3"] }, "k4"] },
  contextMenus: { cm: ["k1", "-", "k2", "-", "k4"] },
} as unknown as LayoutDef
const arrangeable = new Map<string, ArrangeableEntry>([
  ["s", { kind: "slot", title: "S" as never, plugin: "p" }],
  ["m", { kind: "menu", title: "M" as never, plugin: "p" }],
  ["cm", { kind: "contextMenu", title: "CM" as never, plugin: "p" }],
])

test("並べ替え・隠せるスロットとメニューは並べ替えて隠し、右クリックのメニューは隠すだけ。いつも出す物は隠さない。ほかのスロットへの差分は使わない", () => {
  const changed = withMappingChanges(
    layout,
    {
      s: { order: ["c", "b", "a"], hidden: ["b", "a"] },
      fixed: { hidden: ["a"] },
      m: { order: ["k4", "k2", "k1"], hidden: ["k2"] },
      cm: { order: ["k4"], hidden: ["k2"] },
    },
    arrangeable,
    id => id === "a",
  )
  expect(changed.slots).toEqual({ s: ["c", "a"], fixed: ["a", "b"] } as never)
  expect(changed.menus).toEqual({ m: ["k4", "k1"] } as never)
  expect(changed.contextMenus).toEqual({ cm: ["k1", "-", "k4"] } as never)
  // either の組は、どれかのコマンドがいつも出す物なら隠さない
  const either = withMappingChanges(layout, { m: { hidden: ["k2"] } }, arrangeable, id => id === "k3")
  expect(either.menus).toEqual({ m: ["k1", { either: ["k2", "k3"] }, "k4"] } as never)
  expect(withMappingChanges(layout, {}, arrangeable, () => false)).toBe(layout)
})
