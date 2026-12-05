// ex11（ほかのプラグインの列挙に値を足す）で、ディレクトリ構成図の中身のアイコンに足した値が列挙に並ぶことを確かめる
import { expect, test } from "bun:test"
import { enumValuesOf } from "matomezu"
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import EX11 from ".."

const make = (added: readonly (typeof EX11)[] = [EX11]) =>
  createMatomezu({ plugins: BUILTIN, added, controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja" })

test("ほかのプラグインの列挙に足した値が、その列挙の値に並ぶ（足さなければ並ばない）", () => {
  const ids = (added: readonly (typeof EX11)[]) =>
    enumValuesOf(make(added).catalog.core, "@matomezu/dir:node-icon").map(v => v.id)
  expect(ids([EX11])).toContain("ex11:icon-review")
  expect(ids([])).not.toContain("ex11:icon-review")
  expect(
    enumValuesOf(make().catalog.core, "@matomezu/dir:node-icon").find(v => v.id === "ex11:icon-review")?.data,
  ).toEqual({
    kinds: ["folder", "file"],
  })
})

test("自分で宣言した列挙の値を引ける（宣言の value の形の data）", () => {
  const { catalog } = make()
  expect(enumValuesOf(catalog.core, "ex11:level").map(v => [v.id, v.data])).toEqual([["ex11:level-low", { weight: 1 }]])
})
