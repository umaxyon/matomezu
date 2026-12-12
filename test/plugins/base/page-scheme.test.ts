// ページの明暗（base の book-look/tokens.ts の pageSchemeOf・shadesIn）
import { expect, test } from "bun:test"
import type { Shades } from "../../../web/src/core/theme"
import { type PageScheme, pageSchemeOf, shadesIn } from "../../../web/src/plugins/base/book-look/tokens"

test("ページの明暗は紙の色で決まる: 明暗で違えば OS に従い、同じなら紙の色の明るさの側。決まった側では、テーマの値は明暗どちらもその側の値", () => {
  const cases: [Shades | undefined, PageScheme][] = [
    [{ light: "#ffffff", dark: "#ffffff" }, "light"],
    [{ light: "#f4efe4", dark: "#f4efe4" }, "light"],
    [{ light: "#202020", dark: "#202020" }, "dark"],
    [{ light: "#ffffff", dark: "#0d1117" }, "light dark"],
    [{ light: "white", dark: "white" }, "light dark"],
    [undefined, "light dark"],
  ]
  for (const [paper, scheme] of cases) expect(pageSchemeOf(paper), JSON.stringify(paper)).toBe(scheme)
  const tokens = { grid: { light: "#e6e6e1", dark: "#3a3a37" } }
  expect(shadesIn(tokens, "light")).toEqual({ grid: { light: "#e6e6e1", dark: "#e6e6e1" } })
  expect(shadesIn(tokens, "dark")).toEqual({ grid: { light: "#3a3a37", dark: "#3a3a37" } })
  expect(shadesIn(tokens, "light dark")).toBe(tokens)
})
