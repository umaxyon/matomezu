import { expect, test } from "bun:test"
import { npmReadme, readmeRef } from "../../scripts/npm-pack/readme"

const RAW = "https://raw.githubusercontent.com/umaxyon/matomezu/v1.2.3"
const BLOB = "https://github.com/umaxyon/matomezu/blob/v1.2.3"
const convert = (md: string) => npmReadme(md, "v1.2.3", () => true)

test("画像の相対パスは raw の URL に、ほかのファイルは GitHub のページの URL にする", () => {
  expect(convert('<img src=".github/assets/a.png" alt="x" width="600">')).toBe(
    `<img src="${RAW}/.github/assets/a.png" alt="x" width="600">`,
  )
  expect(convert("![図](docs/a.svg)")).toBe(`![図](${RAW}/docs/a.svg)`)
  expect(convert("[License](LICENSE). See [NOTICE](./NOTICE)")).toBe(
    `[License](${BLOB}/LICENSE). See [NOTICE](${BLOB}/NOTICE)`,
  )
  expect(convert("[![図](a.png)](docs/b.md#c)")).toBe(`[![図](${RAW}/a.png)](${BLOB}/docs/b.md#c)`)
  expect(convert("文\n[guide]: docs/b.md")).toBe(`文\n[guide]: ${BLOB}/docs/b.md`)
})

test("URL とページの中のリンクと、リンクでない文は変えない", () => {
  const md = "[a](https://example.com/a.png) [b](#supported-ais) [c](mailto:a@example.com)\n`matomezu open` (docs/a.md)"
  expect(convert(md)).toBe(md)
})

test("リポジトリに無いパスと、npm が切る大きさは止める", () => {
  expect(() => npmReadme("[a](docs/gone.md)", "main", () => false)).toThrow("docs/gone.md")
  expect(() => convert("[a](../out.md)")).toThrow("../out.md")
  expect(() => convert("あ".repeat(22_000))).toThrow("66000 bytes")
})

test("版を決めて出す回はその版のタグを、試しの回は main を指す", () => {
  expect(readmeRef("1.2.3")).toBe("v1.2.3")
  expect(readmeRef(undefined)).toBe("main")
})
