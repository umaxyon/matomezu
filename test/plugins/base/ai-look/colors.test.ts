// AI に見せる描いた色（base の itemAiColors と AI_COLORS_CHECK）: ビルトインのテーマのどれで描いても、色を持つアイテムの役が、計算できない色（unknown）にならない

import { expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Glob } from "bun"
import { buildCoreCatalog } from "../../../../web/src/core/core-catalog"
import { placeableOf } from "../../../../web/src/core/def/page-type"
import { defineTheme } from "../../../../web/src/core/def/theme"
import { NO_PAGE_LOOK } from "../../../../web/src/core/used-pages"
import type { Warning } from "../../../../web/src/core/warnings"
import { PAGE_THEME, themeFits } from "../../../../web/src/plugins/base"
import { aiColorsOfPage, AI_COLORS_CHECK as CHECK, NO_AI_COLORS } from "../../../../web/src/plugins/base/ai-look"
import { PAGE_PAPER_COLOR } from "../../../../web/src/plugins/base/book-look"
import { STANDARD } from "../../../../web/src/plugins/base/looks/standard"
import { CALM } from "../../../../web/src/plugins/base/looks/themes"
import { BUILTIN_PARTS, CORE_CATALOG } from "../../../support"

// 既定だけでは置けないアイテムの項目
const NEEDS: Record<string, object> = {
  "@matomezu/service-icon:shape-service-icon": { icon: "@matomezu/aws-icons:lambda" },
  "@matomezu/scrap:shape-scrap-box": { page: "q", area: { x: 0, y: 0, w: 100, h: 100 }, scale: 1 },
}

// 定義 id のアイテムを、項目の既定で置いた物（形は左上に、つなぐものは位置なしで。色の計算は位置を読まない）
function placed(id: string) {
  const def = CORE_CATALOG.items.get(id)
  const parsed = def?.props.safeParse(NEEDS[id] ?? {})
  const props = parsed?.success ? parsed.data : {}
  return def?.kind === "shape" ? { id, item: id, x: 0, y: 0, w: 100, h: 100, props } : { id, item: id, props }
}

test("ページのタイプとテーマのどの組でも、置けるアイテムの描いた色に unknown が無い", () => {
  let checked = 0
  for (const type of CORE_CATALOG.pageTypes.values()) {
    const items = placeableOf(type).filter(id => {
      const def = CORE_CATALOG.items.get(id) as { aiPaint?: unknown } | undefined
      return def?.aiPaint !== undefined
    })
    if (items.length === 0) continue
    for (const theme of CORE_CATALOG.themes.keys()) {
      if (!themeFits(CORE_CATALOG, type.id, theme)) continue
      const page = { id: "p", type: type.id, settings: { [PAGE_THEME.id]: theme }, items: items.map(placed) }
      const colors = aiColorsOfPage(CORE_CATALOG, page as never, () => undefined, NO_PAGE_LOOK)
      if (colors === NO_AI_COLORS) continue
      expect(JSON.stringify(colors), `${type.id} × ${theme}`).not.toContain('"unknown"')
      checked++
    }
  }
  expect(checked).toBeGreaterThan(0)
})

test("描いた色はページの明暗の値: 紙の色が明暗で同じページではその側の値 1 つ（紙の色の設定で変えた紙も）、明暗で違うページでは明暗ごと", () => {
  const box = "@matomezu/box:shape-nest-box"
  const fillOf = (paper: unknown, settings: Record<string, unknown> = {}) => {
    const theme = defineTheme({
      ...STANDARD,
      base: { ...STANDARD.base, paper: paper as never },
      tokens: { "@matomezu/box:box-fill": { light: "#fafafa", dark: "#202020" } },
    })
    const catalog = buildCoreCatalog({ ...BUILTIN_PARTS, themes: [theme, CALM] })
    const page = {
      id: "p",
      type: "@matomezu/drawing:drawing",
      settings: { [PAGE_THEME.id]: theme.id, ...settings },
      items: [placed(box)],
    }
    const colors = aiColorsOfPage(catalog, page as never, () => undefined, NO_PAGE_LOOK)
    if (colors === NO_AI_COLORS) throw new Error("no colors")
    return colors.defaults[box]?.fill
  }
  expect(fillOf("#ffffff")).toBe("#fafafa")
  expect(fillOf("#ffffff", { [PAGE_PAPER_COLOR.id]: "#181818" })).toBe("#202020")
  expect(fillOf({ light: "#ffffff", dark: "#26262b" })).toEqual({ light: "#fafafa", dark: "#202020" })
})

const ART_CSS = join(import.meta.dir, "../../../../web/src/plugins/base/art/ArtView.module.css")

// プラグイン owner（@matomezu/<名前>）のソースのフォルダ
const folderOf = (owner: string) =>
  ["items", "page-types", "."]
    .map(group => join(import.meta.dir, "../../../../web/src/plugins", group, owner.replace("@matomezu/", "")))
    .find(dir => existsSync(dir))

test("アイテムの aiPaint が読む CSS 変数は、どれもそのプラグインのビューの CSS か、ビューと共に読む TS が使う（ビューの書き方を写した物が、ビューとずれない）", () => {
  let checked = 0
  for (const def of CORE_CATALOG.items.values()) {
    const paint = (def as { aiPaint?: { roles: Record<string, string> } }).aiPaint
    if (!paint) continue
    const owner = def.id.slice(0, def.id.indexOf(":"))
    // シェイプ（base の部品 defineArt で作った形）のビューは base の art
    const dir =
      owner === "@matomezu/art" ? join(import.meta.dir, "../../../../web/src/plugins/base/art") : folderOf(owner)
    expect(dir, owner).toBeDefined()
    const own = [...new Glob("**/*.{module.css,ts,tsx}").scanSync({ cwd: dir as string })]
      .map(f => readFileSync(join(dir as string, f), "utf8"))
      .filter(text => !text.includes("aiPaint:")) // aiPaint を書いた定義そのものは除く
      .join("\n")
    // base の枠 CaptionedFigure で描くビューは、字の色を base の art の CSS で塗る
    const sources = own.includes("<CaptionedFigure") ? own + readFileSync(ART_CSS, "utf8") : own
    for (const [role, text] of Object.entries(paint.roles))
      for (const name of text.match(/--[a-z0-9-]+/g) ?? [])
        expect(sources, `${def.id} ${role} ${name}`).toContain(`var(${name}`)
    checked++
  }
  expect(checked).toBeGreaterThan(5)
})

// 色の確かめ（AI_COLORS_CHECK）の warning
const checkAdded = (catalog: unknown) => CHECK(catalog as never) as Warning[]
// どのプラグインもビルトインと数えずに全部の組を確かめる（台帳アセンブルでは、ビルトインだけで決まる組を飛ばす）
const check = (catalog: object) => checkAdded({ ...catalog, builtinPlugins: new Set() })

test("計算できない書き方の色を持つテーマでは、色が unknown になるアイテムとそのテーマの組を、値を書いたテーマの持ち主の warning（W038）にする", () => {
  expect(check(CORE_CATALOG)).toEqual([])
  const [first] = CORE_CATALOG.themes.values()
  const id = "@test/hsl:hsl"
  const hsl = {
    ...first,
    id,
    themeTypes: "all",
    base: Object.fromEntries(Object.keys(first?.base ?? {}).map(k => [k, "hsl(0 0% 50%)"])),
    tokens: {},
  }
  const found = check({
    ...CORE_CATALOG,
    themes: new Map([...CORE_CATALOG.themes, [id, hsl as never]]),
  } as never)
  expect(found.length).toBeGreaterThan(0)
  expect(found.filter(w => !(w.code === "W038" && w.plugin === "@test/hsl" && w.params.theme === id))).toEqual([])
})

test("アイテムのプラグインが宣言したテーマキーの値が計算できないなら、そのプラグインの warning（W038）。無い CSS 変数を名指す aiPaint はアイテムの持ち主の warning", () => {
  const LIST = "@matomezu/list:shape-list"
  const list = CORE_CATALOG.items.get(LIST) as unknown as { aiPaint: object; tokens: readonly { id: string }[] }
  const hsl = {
    ...list,
    tokens: list.tokens.map(t => (t.id === "@matomezu/list:list-text" ? { id: t.id, value: "hsl(0 0% 0%)" } : t)),
  }
  expect(hsl.tokens).not.toEqual(list.tokens)
  const byToken = check({
    ...CORE_CATALOG,
    items: new Map<string, unknown>([...CORE_CATALOG.items, [LIST, hsl]]),
  } as never)
  expect(byToken.length).toBeGreaterThan(0)
  expect(byToken.every(w => w.plugin === "@matomezu/list")).toBe(true)
  const missing = { ...list, aiPaint: { roles: { line: "var(--no-such-var)" } } }
  const byItem = check({
    ...CORE_CATALOG,
    items: new Map<string, unknown>([...CORE_CATALOG.items, [LIST, missing]]),
  } as never)
  expect(byItem.length).toBeGreaterThan(0)
  expect(byItem.every(w => w.plugin === "@matomezu/list" && w.params.item === LIST)).toBe(true)
})

test("台帳アセンブルでは、タイプ・テーマ・アイテムのどれかが追加プラグインの物の組だけを確かめる", () => {
  const LIST = "@matomezu/list:shape-list"
  const DRAWING = "@matomezu/drawing:drawing"
  const broken = { ...CORE_CATALOG.items.get(LIST as never)!, aiPaint: { roles: { line: "var(--no-such-var)" } } }
  const items = new Map<string, unknown>([...CORE_CATALOG.items, [LIST, broken]])
  expect(checkAdded({ ...CORE_CATALOG, items })).toEqual([])
  // テーマが追加
  const [first] = CORE_CATALOG.themes.values()
  const themes = new Map<string, unknown>([
    ...CORE_CATALOG.themes,
    ["@test/x:t", { ...first, id: "@test/x:t", themeTypes: "all" }],
  ])
  const byTheme = checkAdded({ ...CORE_CATALOG, items, themes })
  expect(byTheme.length).toBeGreaterThan(0)
  expect(byTheme.every(w => w.params.theme === "@test/x:t")).toBe(true)
  // タイプが追加
  const drawing = CORE_CATALOG.pageTypes.get(DRAWING as never)!
  const pageTypes = new Map<string, unknown>([
    ...CORE_CATALOG.pageTypes,
    ["@test/x:p", { ...drawing, id: "@test/x:p" }],
  ])
  expect(checkAdded({ ...CORE_CATALOG, items, pageTypes }).length).toBeGreaterThan(0)
  // アイテムが追加（タイプに置ける物に足す）
  const own = "@test/x:list"
  const placed = { ...drawing, items: { ...drawing.items, allowed: [...drawing.items.allowed, own] } }
  const byItem = checkAdded({
    ...CORE_CATALOG,
    items: new Map<string, unknown>([...CORE_CATALOG.items, [own, { ...broken, id: own }]]),
    pageTypes: new Map<string, unknown>([...CORE_CATALOG.pageTypes, [DRAWING, placed]]),
  })
  expect(byItem.length).toBeGreaterThan(0)
  expect(byItem.every(w => w.params.item === own)).toBe(true)
})
