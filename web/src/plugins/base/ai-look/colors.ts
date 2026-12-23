// AI に見せる、描いた色（read_page に添える colors）: 利用者が「赤い箱」「灰色の線」と指した物を、AI が引けるように。
// ページのタイプのプレゼンテーションの aiColors が決める（無ければ添えない）。置いたアイテムで描くプレゼンテーション（紙など）は itemAiColors を使う。
// 形とつなぐものの色は、アイテムの定義の aiPaint（役ごとの描く色の CSS の書き方と、色を当てる CSS 変数）を、ビューと同じテーマの値で計算する。
// アイテムの種類ごとの既定の色を 1 回と、既定と違う色で描く形（色やテーマを持つ形）だけを形ごとに。紙の色と、ページで使う文字の色も

import { NO_PAGE } from "../../../core/book"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { pageType } from "../../../core/core-catalog"
import type { ConnectorData, ShapeData, ShapeItemDef } from "../../../core/def/item"
import { type PageTypeDef, placeableOf } from "../../../core/def/page-type"
import { ownTokenVarName, type TokenDef, tokenVarName } from "../../../core/def/theme"
import { splitId } from "../../../core/names"
import { connectorsOf, type ItemPage, walkShapes } from "../../../core/placed"
import type { Page } from "../../../core/schema/book"
import type { Shades } from "../../../core/theme"
import { scopeTokenIds } from "../../../core/token-scope"
import { type PageLook, type UsedPages, usedPagesOf } from "../../../core/used-pages"
import { type Warning, warning } from "../../../core/warnings"
import {
  borrowedTokenDefs,
  itemThemeTokens,
  NO_ITEM_THEME,
  PAGE_THEME,
  pageTokens,
  tokenDefsOf,
} from "../book-look/look"
import { themeFits } from "../book-look/theme-types"
import { pageSchemeOf, shadesIn } from "../book-look/tokens"
import { NO_SHAPE_DEF, shapeDefOf } from "../place/placed"
import { searchableOf } from "../search/search"
import { parseRich, textColorRef } from "../text/rich"
import { type TextColorValues, textColorsOf, USER_TEXT_COLORS } from "../text/text-colors"
import { ofAddedPlugin } from "../utils/added-plugin"
import { COLOR_UNKNOWN, type CssVars, hexOf, over, parseCssColor, type Rgba } from "./css-color"

// 色の役: 塗り・文字・線
const PAINT_ROLES = ["fill", "text", "line"] as const
type PaintRole = (typeof PAINT_ROLES)[number]

// 描いた色: #rrggbb（明暗で違えば両方）。計算できない書き方の色は COLOR_UNKNOWN
type AiColor = string | { light: string; dark: string } | typeof COLOR_UNKNOWN
type AiPaint = Partial<Record<PaintRole, AiColor>>

export interface AiColors {
  defaults: Record<string, AiPaint> // アイテムの id ごとの既定の色（ページに置いたアイテムだけ）
  overrides: Record<string, AiPaint> // 既定と違う色で描く形の id ごとの色
  paper: AiColor // 紙の色
  textColors: Record<string, string> // ページの文字に使った文字の色（本文に書く名前 → #rrggbb）
}

// アイテムの定義が書く、AI に見せる色: 役ごとの描く色の CSS の書き方（ビューと同じ。var(--テーマキーの名前) や color-mix(…)）と、
// 置いた物 item の要素に置く CSS 変数（色を当てるときの上書きと、いつも置く物。ビューと同じ関数。used は形が描くのに使うほかのページ）
interface AiPaintDef<D> {
  roles: PaintRoles
  vars?(item: D, used: UsedPages): Readonly<Record<string, string>> | undefined
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    aiPaint?: AiPaintDef<D>
  }
  interface ConnectorItemExtras<D extends ConnectorData = ConnectorData> {
    aiPaint?: AiPaintDef<D>
  }
  interface PresentationExtras {
    // ページ page の描いた色（setting は利用者の設定の項目の値を引く口、look はほかのページを引く口。無ければ添えない）
    aiColors?(catalog: CoreCatalog, page: ItemPage, setting: (id: string) => unknown, look: PageLook): AiColors
  }
}

// 描いた色を答えない（ページのタイプのプレゼンテーションが aiColors を持たない）
export const NO_AI_COLORS = "none"

// ページ page の描いた色（ページのタイプのプレゼンテーションが aiColors を持たなければ NO_AI_COLORS）
export function aiColorsOfPage(
  catalog: CoreCatalog,
  page: ItemPage,
  setting: (id: string) => unknown,
  look: PageLook,
): AiColors | typeof NO_AI_COLORS {
  const aiColors = catalog.presentations.get(pageType(catalog, page.type).presentation)?.aiColors
  return aiColors ? aiColors(catalog, page, setting, look) : NO_AI_COLORS
}

type Tokens = Readonly<Record<string, Shades>>
const SHADES = ["light", "dark"] as const

// テーマの値 tokens と、要素に置いた CSS 変数 own から、明暗の片方 shade の CSS 変数を引く口（ビューの要素に置かれる名前: --theme-… と、short のテーマキーの --<名前>）
function varsOf(
  tokens: Tokens,
  own: Readonly<Record<string, string>>,
  short: ReadonlySet<string>,
  shade: "light" | "dark",
): CssVars {
  const table = new Map<string, string>()
  for (const [id, v] of Object.entries(tokens)) {
    table.set(tokenVarName(id), v[shade])
    if (short.has(id)) table.set(ownTokenVarName(id), v[shade])
  }
  return name => own[name] ?? table.get(name)
}

const PAPER_VAR = tokenVarName("paper")

// 短い名前で置くテーマキーが無いとき
const NO_SHORT: ReadonlySet<string> = new Set()
// アイテム item のプラグインの物を描く要素に、短い名前で置くテーマキー（宣言した物と名指した物。土台の tokenScopeOf と同じ）
const shortOf = (catalog: CoreCatalog, item: string): ReadonlySet<string> =>
  new Set(scopeTokenIds(catalog, splitId(item).owner ?? ""))

// CSS の色の書き方 css の、明暗ごとの色（透ける色は紙の色に重ねる）
function colorOf(css: string, vars: Record<"light" | "dark", CssVars>): AiColor {
  const [light, dark] = SHADES.map(shade => {
    const c = parseCssColor(css, vars[shade])
    if (c === COLOR_UNKNOWN) return COLOR_UNKNOWN
    const paper = parseCssColor(`var(${PAPER_VAR})`, vars[shade])
    const under: Rgba = paper === COLOR_UNKNOWN ? { r: 255, g: 255, b: 255, a: 1 } : { ...paper, a: 1 }
    return hexOf(c.a < 1 ? over(c, under) : c)
  }) as [string, string]
  if (light === COLOR_UNKNOWN || dark === COLOR_UNKNOWN) return COLOR_UNKNOWN
  return light === dark ? light : { light, dark }
}

// 定義 def の役ごとの色（tokens のテーマの値で、要素に own を置いて描いたとき）
function paintOf(
  def: AiPaintDef<never>,
  short: ReadonlySet<string>,
  tokens: Tokens,
  own: Readonly<Record<string, string>>,
): AiPaint {
  const vars = { light: varsOf(tokens, own, short, "light"), dark: varsOf(tokens, own, short, "dark") }
  return Object.fromEntries(
    Object.entries(def.roles).map(([role, css]) => [role, colorOf(css as string, vars)]),
  ) as AiPaint
}

// テーマの値 tokens の紙の色
const paperOf = (tokens: Tokens): AiColor =>
  colorOf(`var(${PAPER_VAR})`, {
    light: varsOf(tokens, {}, NO_SHORT, "light"),
    dark: varsOf(tokens, {}, NO_SHORT, "dark"),
  })

// ページ page を描くテーマの値（ページの明暗の決まったページでは、明暗のどちらもその側の値。ビューと同じ）
const drawnTokens = (catalog: CoreCatalog, page: ItemPage): Tokens => {
  const tokens = pageTokens(catalog, page)
  return shadesIn(tokens, pageSchemeOf(tokens.paper))
}

const samePaint = (a: AiPaint, b: AiPaint) => JSON.stringify(a) === JSON.stringify(b)

// ページで使った文字の色（本文に書く名前 → #rrggbb。利用者の上書きを重ねる）: ページの探す文字（プレゼンテーションの search）のうち、装飾を読む物の文字の色だけ
function usedTextColors(catalog: CoreCatalog, page: Page, setting: (id: string) => unknown): Record<string, string> {
  const viewer = setting(USER_TEXT_COLORS.id) as TextColorValues
  const searchable = searchableOf(catalog, page)
  const pieces = searchable === "none" ? [] : searchable.piecesOf(page, catalog)
  const used = new Set(
    pieces.flatMap(p =>
      p.marks === "none" ? [] : parseRich(p.text, p.marks).flatMap(line => line.runs.map(r => r.color)),
    ),
  )
  return Object.fromEntries(
    [...textColorsOf(catalog, page, viewer)].filter(([id]) => used.has(id)).map(([id, hex]) => [textColorRef(id), hex]),
  )
}

// アイテムの定義 def のテーマキー（定義のものと、そのプラグインが出したもの。ビューが個別のテーマで置く物）
const ownTokens = (catalog: CoreCatalog, def: ShapeItemDef): TokenDef[] => {
  const owner = splitId(def.id).owner
  return [
    ...def.tokens,
    ...[...catalog.tokens.values()].filter(t => splitId(t.id).owner === owner),
    ...borrowedTokenDefs(catalog, def),
  ]
}

// つなぐものは、描くのにほかのページを使わない
const CONNECTOR_USES_NO_PAGES: UsedPages = { page: () => NO_PAGE }

// 置いたアイテムで描くページ page の描いた色: どの深さの形も、つなぐものも。
// 形の個別のテーマ（定義の themeProp）は、その形を描くテーマの値だけを上書きする（ビューはその形の枠の要素に CSS 変数を置き、中の形はその要素の外に描くので継がない）
export function itemAiColors(
  catalog: CoreCatalog,
  page: ItemPage,
  setting: (id: string) => unknown,
  look: PageLook,
): AiColors {
  const base = drawnTokens(catalog, page)
  const scheme = pageSchemeOf(base.paper)
  const defaults: Record<string, AiPaint> = {}
  const overrides: Record<string, AiPaint> = {}
  const add = (
    id: string,
    item: string,
    def: AiPaintDef<never>,
    tokens: Tokens,
    own: Record<string, string> | undefined,
  ) => {
    const short = shortOf(catalog, item)
    defaults[item] ??= paintOf(def, short, base, {})
    const paint = paintOf(def, short, tokens, own ?? {})
    if (!samePaint(paint, defaults[item] as AiPaint)) overrides[id] = paint
  }
  for (const { shape } of walkShapes(page)) {
    const def = shapeDefOf(catalog, shape.item)
    if (def === NO_SHAPE_DEF) continue
    const theme = def.themeProp ? (shape.props as Record<string, unknown>)[def.themeProp] : undefined
    const own =
      typeof theme === "string" ? itemThemeTokens(catalog, page.type, theme, ownTokens(catalog, def)) : NO_ITEM_THEME
    const tokens = own === NO_ITEM_THEME ? base : { ...base, ...shadesIn(own, scheme) }
    if (def.aiPaint)
      add(
        shape.id,
        shape.item,
        def.aiPaint as AiPaintDef<never>,
        tokens,
        def.aiPaint.vars?.(shape, usedPagesOf(catalog, shape, look)) as never,
      )
  }
  for (const c of connectorsOf(page)) {
    const def = catalog.items.get(c.item)
    if (def?.kind !== "connector" || !def.aiPaint) continue
    add(c.id, c.item, def.aiPaint as AiPaintDef<never>, base, def.aiPaint.vars?.(c, CONNECTOR_USES_NO_PAGES) as never)
  }
  return { defaults, overrides, paper: paperOf(base), textColors: usedTextColors(catalog, page, setting) }
}

// 役ごとの描く色の CSS の書き方（ビューと同じ）
export type PaintRoles = Partial<Record<PaintRole, string>>

// プレゼンテーションが描く物（木の節など）のうち、要素に CSS 変数 own（置かなければ空）を置いて既定と違う色で描くかもしれない物の 1 つ: id と、種類 kind（kinds の名前）
export interface PresentationPaint {
  id: string
  kind: string
  own: Readonly<Record<string, string>>
}

// プラグイン owner のプレゼンテーションが描くページ page の描いた色: ページに描く種類 kinds（名前 → 役ごとの描く色）の既定の色を 1 回と、
// painted のうち既定と違う物だけを id ごとに。紙の色と、ページで使う文字の色も
export function presentationAiColors(
  catalog: CoreCatalog,
  page: ItemPage,
  setting: (id: string) => unknown,
  owner: string,
  kinds: Readonly<Record<string, PaintRoles>>,
  painted: readonly PresentationPaint[],
): AiColors {
  const base = drawnTokens(catalog, page)
  const short = new Set(scopeTokenIds(catalog, owner))
  const defaults = Object.fromEntries(
    Object.entries(kinds).map(([kind, roles]) => [kind, paintOf({ roles }, short, base, {})]),
  )
  const overrides: Record<string, AiPaint> = {}
  for (const p of painted) {
    const roles = kinds[p.kind]
    if (!roles) continue
    const paint = paintOf({ roles }, short, base, p.own)
    if (!samePaint(paint, defaults[p.kind] as AiPaint)) overrides[p.id] = paint
  }
  return { defaults, overrides, paper: paperOf(base), textColors: usedTextColors(catalog, page, setting) }
}

// 描いた色 colors のうち、id が keep の物（read_page で物を指したとき）: 既定と違う物は keep の物だけ、既定は keep の物のアイテムの物だけ
// （置いたアイテムで描かないページの既定は、物の id から種類を引けないので、そのまま）
export function aiColorsWithin(page: ItemPage, colors: AiColors, keep: (id: string) => boolean): AiColors {
  const overrides = Object.fromEntries(Object.entries(colors.overrides).filter(([id]) => keep(id)))
  const kept = [...walkShapes(page).map(w => w.shape), ...connectorsOf(page)].filter(i => keep(i.id))
  if (kept.length === 0) return { ...colors, overrides }
  const items = new Set<string>(kept.map(i => i.item))
  const defaults = Object.fromEntries(Object.entries(colors.defaults).filter(([item]) => items.has(item)))
  return { ...colors, defaults, overrides }
}

// テーマの値 tokens を、ビューの要素に置かれる名前（--theme-…）で引く表（明暗ごと）と、その名前からテーマキーの id を引く表
type ThemeVars = {
  readonly values: Record<"light" | "dark", ReadonlyMap<string, string>>
  readonly byVar: ReadonlyMap<string, string>
}
function themeVarsOf(tokens: Tokens): ThemeVars {
  const values = { light: new Map<string, string>(), dark: new Map<string, string>() }
  const byVar = new Map<string, string>()
  for (const [id, v] of Object.entries(tokens)) {
    const name = tokenVarName(id)
    values.light.set(name, v.light)
    values.dark.set(name, v.dark)
    byVar.set(name, id)
  }
  return { values, byVar }
}

// テーマの値（themeVarsOf）を、短い名前 short のテーマキーも置いた要素で引く口（明暗ごと）と、CSS 変数の名前からテーマキーの id を引く口
// （ページのタイプとテーマごとの表に、アイテムの持ち主の短い名前だけを重ねて組む。短い名前は theme- で始まらない（E306）ので、varsOf と同じ値を引く）
type TokenVars = {
  readonly vars: Record<"light" | "dark", CssVars>
  readonly idOf: (name: string) => string | undefined
}
function tokenVarsOf(tokens: Tokens, theme: ThemeVars, short: ReadonlySet<string>): TokenVars {
  const own = { light: new Map<string, string>(), dark: new Map<string, string>() }
  const ownIds = new Map<string, string>()
  for (const id of short) {
    const v = tokens[id]
    if (v === undefined) continue
    const name = ownTokenVarName(id)
    own.light.set(name, v.light)
    own.dark.set(name, v.dark)
    ownIds.set(name, id)
  }
  const layered =
    (shade: "light" | "dark"): CssVars =>
    name =>
      own[shade].get(name) ?? theme.values[shade].get(name)
  return {
    vars: { light: layered("light"), dark: layered("dark") },
    idOf: name => ownIds.get(name) ?? theme.byVar.get(name),
  }
}

// 役ごとの描く色の書き方 roles を、テーマの値（明暗の両方。tokenVarsOf）で計算したとき、計算できない値を持つテーマキーの id（色の書き方でない値）。
// 計算できないのに、そうした値が無いとき（代わりの無い var が無い CSS 変数を名指した）は NO_TOKEN
const NO_TOKEN = ""
function unreadableTokens(roles: PaintRoles, { vars: byShade, idOf }: TokenVars): Set<string> {
  const found = new Set<string>()
  for (const shade of SHADES) {
    const vars = byShade[shade]
    for (const css of Object.values(roles)) {
      const seen: string[] = []
      const tracing: CssVars = name => {
        seen.push(name)
        return vars(name)
      }
      if (parseCssColor(css, tracing) !== COLOR_UNKNOWN) continue
      const names = seen.filter(name => {
        const value = vars(name)
        if (value === undefined) return false // 代わりの書き方を持つ var もあるので、無い変数だけでは決めない
        return (
          !value.includes("var(") &&
          !/^-?[\d.]+%$/.test(value.trim()) &&
          parseCssColor(value, () => undefined) === COLOR_UNKNOWN
        )
      })
      if (names.length === 0) found.add(NO_TOKEN)
      for (const name of names) found.add(idOf(name) ?? NO_TOKEN)
    }
  }
  return found
}

// テーマ theme で描くページのタイプ type の、テーマキー id の値を書いた者（値を引く順と同じ）: テーマの上書きか共通のテーマキーならテーマの持ち主、
// 宣言の themeValues か既定の値なら宣言したプラグイン、共通のテーマキーに従う宣言（fallback）ならテーマの持ち主
function tokenWriter(catalog: CoreCatalog, type: PageTypeDef, theme: string, id: string): string {
  const def = catalog.themes.get(theme)
  const decl = tokenDefsOf(catalog, type).find(t => t.id === id)
  const byTheme =
    def?.tokens?.[id] !== undefined ||
    (def !== undefined && id in def.base) ||
    (decl !== undefined && decl.themeValues?.[theme as never] === undefined && "fallback" in decl)
  return splitId(byTheme ? theme : id).owner ?? ""
}

// AI に見せる色が計算できない（unknown）アイテムとテーマの組（W038）: ページのタイプに置けるアイテムの aiPaint を、そのタイプに合うテーマの値で既定の色にして確かめる。
// warning は、計算できない値を書いた者（テーマの持ち主か、テーマキーを宣言したプラグイン）のもの。aiPaint が無い CSS 変数を名指すなら、アイテムの持ち主のもの。
// タイプ・テーマ・アイテムのどれかが追加プラグインの物の組だけを確かめる（ビルトインだけの組はテストが確かめる）
export const AI_COLORS_CHECK: CatalogCheckDef = catalog => {
  const found = new Map<string, Warning>()
  // 短い名前のテーマキーはアイテムの持ち主だけで決まるので、持ち主ごとに 1 度だけ引く（エンジンを作るたびに流れる）
  const shorts = new Map<string, ReadonlySet<string>>()
  for (const type of catalog.pageTypes.values())
    for (const theme of catalog.themes.keys()) {
      if (!themeFits(catalog, type.id, theme)) continue
      const whole = ofAddedPlugin(catalog, type.id) || ofAddedPlugin(catalog, theme)
      const items = placeableOf(type).filter(
        item => catalog.items.get(item)?.aiPaint && (whole || ofAddedPlugin(catalog, item)),
      )
      if (items.length === 0) continue
      const tokens = pageTokens(catalog, { type: type.id, settings: { [PAGE_THEME.id]: theme } } as unknown as Page)
      const themeVars = themeVarsOf(tokens)
      const varsByOwner = new Map<string, TokenVars>()
      for (const item of items) {
        const def = catalog.items.get(item)
        if (!def?.aiPaint) continue
        const owner = splitId(item).owner ?? ""
        const short = shorts.get(owner) ?? shortOf(catalog, item)
        shorts.set(owner, short)
        const vars = varsByOwner.get(owner) ?? tokenVarsOf(tokens, themeVars, short)
        varsByOwner.set(owner, vars)
        for (const token of unreadableTokens(def.aiPaint.roles, vars)) {
          const plugin = token === NO_TOKEN ? owner : tokenWriter(catalog, type, theme, token)
          found.set(`${plugin} ${item} ${theme}`, warning("W038", plugin, { item, theme }))
        }
      }
    }
  return [...found.values()]
}
