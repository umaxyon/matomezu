// テーマタイプ（base の book-look/theme-types.ts。追加プラグインが足すテーマタイプは見本の ex8 で確かめる）: タイプが使えるテーマは、"all" のテーマと、テーマタイプが重なるテーマ。既定のテーマが使えなければ E039、テーマタイプを書いていなければ E040
import { expect, test } from "bun:test"
import { settingSchema } from "../../web/src/core/settings"
import { BUILTIN } from "../../web/src/plugins"
import { PAGE_THEME, themeFits, themesFor } from "../../web/src/plugins/base"
import { assemble, type Plugin } from "../../web/src/store/plugin"
import { CORE_CATALOG } from "../support"

const ids = (type: string) => themesFor(CORE_CATALOG, type).map(t => t.id)

test("図のタイプは all と図のテーマを、マークダウンは all と文書のテーマをを選べる", () => {
  expect(ids("@matomezu/drawing:drawing")).toEqual([
    "@matomezu/base:standard",
    "@matomezu/base:sticky",
    "@matomezu/base:simple",
    "@matomezu/base:matomezu",
    "@matomezu/base:calm",
    "@matomezu/base:letterpress",
    "@matomezu/base:fruit",
  ])
  expect(ids("@matomezu/markdown:markdown")).toEqual(["@matomezu/base:standard", "@matomezu/markdown:github-like"])
  expect(themeFits(CORE_CATALOG, "@matomezu/drawing:drawing", "@matomezu/markdown:github-like")).toBe(false)
  expect(themeFits(CORE_CATALOG, "@matomezu/drawing:drawing", "nope")).toBe(false)
})

test("ページのテーマの項目の値の形は、ページのタイプが使えるテーマだけ（利用者の設定の項目として組み立てれば、全部のテーマ）", () => {
  const drawing = settingSchema(CORE_CATALOG, PAGE_THEME, { pageType: "@matomezu/drawing:drawing" })
  expect(drawing.safeParse("@matomezu/base:sticky").success).toBe(true)
  expect(drawing.safeParse("@matomezu/markdown:github-like").success).toBe(false)
  const markdown = settingSchema(CORE_CATALOG, PAGE_THEME, { pageType: "@matomezu/markdown:markdown" })
  expect(markdown.safeParse("@matomezu/markdown:github-like").success).toBe(true)
  expect(markdown.safeParse("@matomezu/base:sticky").success).toBe(false)
})

// base のプラグインのテーマとタイプを変えた台帳アセンブルの error の番号
function codes(change: (p: Plugin) => Plugin): string[] {
  try {
    assemble((BUILTIN as readonly Plugin[]).map(change))
    return []
  } catch (e) {
    return ((e as { details?: { code: string }[] }).details ?? []).map(p => p.code)
  }
}

test("タイプの既定のテーマが、そのタイプの使えるテーマでなければ E039。テーマタイプを書いていないテーマ・タイプは E040", () => {
  expect(
    codes(p =>
      p.id === "@matomezu/markdown"
        ? { ...p, pageTypes: (p.pageTypes ?? []).map(t => ({ ...t, theme: "@matomezu/base:sticky" })) }
        : p,
    ),
  ).toEqual(["E039"])
  expect(
    codes(p =>
      p.id === "@matomezu/markdown"
        ? {
            ...p,
            themes: (p.themes ?? []).map(t => ({ ...t, themeTypes: undefined as never })),
            pageTypes: (p.pageTypes ?? []).map(t => ({ ...t, themeTypes: undefined as never })),
          }
        : p,
    ),
  ).toEqual(["E040", "E040"])
})
