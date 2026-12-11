import { expect, test } from "bun:test"
import { importsIn, localName } from "../../scripts/import-graph"

// 型だけの読み込みは、import type・export type と、{ … } の名前が全部 type 付きで外の名前が無い物
test("importsIn tells the reads that are only types", () => {
  const text = [
    'import type { A } from "./a"',
    'import { type B, type C as D } from "./b"',
    'import { type E, f } from "./c"',
    'import G, { type H } from "./d"',
    'export type { I } from "./e"',
    'export { type J } from "./f"',
    'export * from "./g"',
    'import "./h.css"',
    'const k = await import("./i")',
    "  const s = 'import { x } from \"./in-a-string\"'",
  ].join("\n")
  expect(importsIn(text).map(i => [i.to, i.kind, i.typeOnly])).toEqual([
    ["./a", "import", true],
    ["./b", "import", true],
    ["./c", "import", false],
    ["./d", "import", false],
    ["./e", "export", true],
    ["./f", "export", true],
    ["./g", "export", false],
    ["./h.css", "side", false],
    ["./i", "dynamic", false],
  ])
  const [, b, , d] = importsIn(text)
  expect(b?.names.map(localName)).toEqual(["B", "D"])
  expect(d?.whole).toEqual(["G"])
})
