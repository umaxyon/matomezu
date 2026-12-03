import { expect, test } from "bun:test"
import { readMappingChanges, withoutPluginsIn } from "../../web/src/core/ui-mapping-changes"

test("設定の値から、形の合う所だけを読む", () => {
  expect(readMappingChanges(null)).toEqual({})
  expect(readMappingChanges([1])).toEqual({})
  expect(readMappingChanges({ s: { order: ["a", 1], hidden: "x" }, t: 3 })).toEqual({ s: { order: ["a"] } })
})

test("プラグインの物を消した差分は、そのプラグインのスロット・メニューと、そのプラグインの物の id を消す", () => {
  expect(
    withoutPluginsIn({ "b:s": { order: ["p:w", "b:x"], hidden: ["p:w"] }, "p:bar": { order: ["p:a"] } }, ["p"]),
  ).toEqual({ "b:s": { order: ["b:x"], hidden: [] } })
})
