// Checks, for ex11 (adding values to another plugin's enum), that the values added to the directory diagram's content icons appear in the enum
import { expect, test } from "bun:test"
import { enumValuesOf } from "matomezu"
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import EX11 from ".."

const make = (added: readonly (typeof EX11)[] = [EX11]) =>
  createMatomezu({ plugins: BUILTIN, added, controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja" })

test("a value added to another plugin's enum appears among that enum's values (and does not appear if not added)", () => {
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

test("values of its own declared enum can be looked up (data in the shape of the declaration's value)", () => {
  const { catalog } = make()
  expect(enumValuesOf(catalog.core, "ex11:level").map(v => [v.id, v.data])).toEqual([["ex11:level-low", { weight: 1 }]])
})
