import { expect, test } from "bun:test"
import { buildCoreCatalog } from "../../web/src/core/core-catalog"
import { defineTheme, ownTokenVarsOf, tokenVarName } from "../../web/src/core/def/theme"
import { type PageScheme, pageSchemeOf, type Shades, shadesIn } from "../../web/src/core/theme"
import { resolveTokens, shades } from "../../web/src/plugins/base/book-look/tokens"
import { STANDARD } from "../../web/src/plugins/base/looks/standard"
import { LIST_FILL } from "../../web/src/plugins/items/list/list"
import { NODE_FILL } from "../../web/src/plugins/page-types/tree/tree"
import { themeVars } from "../../web/src/ui/theme-vars"
import { BUILTIN_PARTS } from "../support"

test("テーマキーの値は、色 1 つか片方だけなら明暗どちらでもその色、両方なら明暗ごとの色", () => {
  expect(shades("#fff")).toEqual({ light: "#fff", dark: "#fff" })
  expect(shades({ light: "#fff" })).toEqual({ light: "#fff", dark: "#fff" })
  expect(shades({ dark: "#222" })).toEqual({ light: "#222", dark: "#222" })
  expect(shades({ light: "#fff", dark: "#222" })).toEqual({ light: "#fff", dark: "#222" })
})

test("明暗で違う色は light-dark() の CSS 変数になる（どちらで描くかはページを描く所が置く color-scheme で決まり、themeVars は置かない）", () => {
  const night = defineTheme({ ...STANDARD, base: { ...STANDARD.base, paper: { light: "#ffffff", dark: "#26262b" } } })
  const catalog = buildCoreCatalog({ ...BUILTIN_PARTS, themes: [night] })
  const vars = themeVars(
    resolveTokens(catalog, "@matomezu/base:standard", [{ id: "@matomezu/box:box-fill", fallback: "paper" }]),
  ) as Record<string, string>
  expect(vars["--theme-paper"]).toBe("light-dark(#ffffff, #26262b)")
  expect(vars[tokenVarName("@matomezu/box:box-fill")]).toBe("light-dark(#ffffff, #26262b)")
  expect(vars["--theme-text"]).toBe(STANDARD.base.text)
  expect(vars.colorScheme).toBeUndefined()
})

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

test("テーマキーの CSS 変数の名前: 土台のテーマキーは --theme-<名前>、プラグインのテーマキーは中だけの名前（id ごとに別）で、見た目では --<名前>", () => {
  expect(tokenVarName("paper")).toBe("--theme-paper")
  expect(tokenVarName("palette.primary.ink")).toBe("--theme-palette-primary-ink")
  expect(tokenVarName("@matomezu/box:box-fill")).toBe("--theme-_40matomezu_2fbox_3abox-fill")
  expect(tokenVarName("a.b:fill")).not.toBe(tokenVarName("a-b:fill"))
  expect(Object.keys(themeVars({ "ex3:star-fill": shades("#ffd34d") }))).toContain(tokenVarName("ex3:star-fill"))
  // 短い名前は、渡したテーマキーのものだけ
  expect(ownTokenVarsOf(["ex3:star-fill"])).toEqual({ "--star-fill": `var(${tokenVarName("ex3:star-fill")})` })
})

test("色の候補に使うテーマキーの定義（ダイアログが持つ物）は長い id で宣言する", () => {
  for (const def of [LIST_FILL, NODE_FILL]) expect(def.id.startsWith("@matomezu/")).toBe(true)
})

test("テーマキーの値は、テーマの上書き、宣言のテーマごとの値、既定の順に引く", () => {
  const def = {
    id: "@matomezu/box:box-fill",
    fallback: "fill",
    themeValues: { "@matomezu/base:sticky": "#111111", "@matomezu/base:simple": "#222222" },
  } as const
  const own = defineTheme({ ...STANDARD, id: "@matomezu/base:sticky", tokens: { "@matomezu/box:box-fill": "#333333" } })
  const bare = defineTheme({ ...STANDARD, id: "@matomezu/base:simple" })
  const none = defineTheme({ ...STANDARD, id: "@matomezu/base:standard" })
  const catalog = buildCoreCatalog({ ...BUILTIN_PARTS, themes: [own, bare, none] })
  const at = (theme: string) => resolveTokens(catalog, theme, [def])["@matomezu/box:box-fill"]?.light
  expect(at("@matomezu/base:sticky")).toBe("#333333")
  expect(at("@matomezu/base:simple")).toBe("#222222")
  expect(at("@matomezu/base:standard")).toBe(STANDARD.base.fill)
})
