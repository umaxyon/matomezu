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

test("a bird palette added to base's enum comes after base's palettes, with its three colors", () => {
  const values = enumValuesOf(make().catalog.core, "@matomezu/base:bird-palette")
  expect(values.at(-1)).toMatchObject({
    id: "ex11:bird-palette-cherry-soda",
    data: { feather: "#B0243F", inner: "#FFE3E8", flag: "#5EC8E5" },
  })
  expect(enumValuesOf(make([]).catalog.core, "@matomezu/base:bird-palette").map(v => v.id)).not.toContain(
    "ex11:bird-palette-cherry-soda",
  )
})

test("a bird added to base's enum comes after base's birds, with the folder of its pictures and its palette", () => {
  const values = enumValuesOf(make().catalog.core, "@matomezu/base:bird-kind")
  expect(values.at(-1)).toMatchObject({
    id: "ex11:bird-kind-hina",
    data: { dir: "birds/hina", palette: "ex11:bird-palette-cherry-soda" },
  })
  expect(enumValuesOf(make([]).catalog.core, "@matomezu/base:bird-kind").map(v => v.id)).not.toContain(
    "ex11:bird-kind-hina",
  )
})
