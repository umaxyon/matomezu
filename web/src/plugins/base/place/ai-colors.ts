// AI に見せる、描いた色（read_page に添える colors）: 利用者が「赤い箱」「灰色の線」と指した物を、AI が引けるように。
// ページのタイプのプレゼンテーションの aiColors が決める（無ければ添えない）。置いたアイテムで描くプレゼンテーション（紙など）は itemAiColors を使う。
// 形とつなぐものの色は、アイテムの定義の aiPaint（役ごとの描く色の CSS の書き方と、色を当てる CSS 変数）を、ビューと同じテーマの値で計算する。
// アイテムの種類ごとの既定の色を 1 回と、既定と違う色で描く形（色やテーマを持つ形と、テーマを持つ形の中の形）だけを形ごとに。紙の色と、ページで使う文字の色も

import type { CoreCatalog } from "../../../core/core-catalog"
import { pageType } from "../../../core/core-catalog"
import type { ConnectorData, ShapeData, ShapeItemDef } from "../../../core/def/item"
import { ownTokenVarName, type TokenDef, tokenVarName } from "../../../core/def/theme"
import { splitId } from "../../../core/names"
import { connectorsOf, type ItemPage, walkShapes } from "../../../core/placed"
import type { Page } from "../../../core/schema/book"
import type { Shades } from "../../../core/theme"
import { itemThemeTokens, NO_ITEM_THEME, pageTokens } from "../book-look/look"
import { textColorRef } from "../text/rich"
import { type TextColorValues, textColorsOf, USER_TEXT_COLORS } from "../text/text-colors"
import { COLOR_UNKNOWN, type CssVars, hexOf, over, parseCssColor, type Rgba } from "../utils/css-color"
import { NO_SHAPE_DEF, shapeDefOf } from "./placed"

// 色の役: 塗り・文字・線
const PAINT_ROLES = ["fill", "text", "line"] as const
type PaintRole = (typeof PAINT_ROLES)[number]

// 描いた色: #rrggbb（明暗で違えば両方）。計算できない書き方の色は COLOR_UNKNOWN
type AiColor = string | { light: string; dark: string } | typeof COLOR_UNKNOWN
type AiPaint = Partial<Record<PaintRole, AiColor>>

export interface AiColors {
  defaults: Record<string, AiPaint> // アイテムの id ごとの既定の色（ページに置いたアイテムだけ）
  shapes: Record<string, AiPaint> // 既定と違う色で描く形の id ごとの色
  paper: AiColor // 紙の色
  textColors: Record<string, string> // ページの文字に使った文字の色（本文に書く名前 → #rrggbb）
}

// アイテムの定義が書く、AI に見せる色: 役ごとの描く色の CSS の書き方（ビューと同じ。var(--テーマキーの名前) や color-mix(…)）と、
// 置いた物 item の要素に置く CSS 変数（色を当てるときの上書きと、いつも置く物。ビューと同じ関数）
interface AiPaintDef<D> {
  roles: Partial<Record<PaintRole, string>>
  vars?(item: D): Readonly<Record<string, string>> | undefined
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    aiPaint?: AiPaintDef<D>
  }
  interface ConnectorItemExtras<D extends ConnectorData = ConnectorData> {
    aiPaint?: AiPaintDef<D>
  }
  interface PresentationExtras {
    // ページ page の描いた色（setting は利用者の設定の項目の値を引く口。無ければ添えない）
    aiColors?(catalog: CoreCatalog, page: ItemPage, setting: UserSetting): AiColors
  }
}

// 描いた色を答えない（ページのタイプのプレゼンテーションが aiColors を持たない）
export const NO_AI_COLORS = "none"

// ページ page の描いた色（ページのタイプのプレゼンテーションが aiColors を持たなければ NO_AI_COLORS）
export function aiColorsOfPage(
  catalog: CoreCatalog,
  page: ItemPage,
  setting: UserSetting,
): AiColors | typeof NO_AI_COLORS {
  const aiColors = catalog.presentations.get(pageType(catalog, page.type).presentation)?.aiColors
  return aiColors ? aiColors(catalog, page, setting) : NO_AI_COLORS
}

type Tokens = Readonly<Record<string, Shades>>
const SHADES = ["light", "dark"] as const

// テーマの値 tokens と、要素に置いた CSS 変数 own から、明暗の片方 shade の CSS 変数を引く口（ビューの要素に置かれる名前: --theme-… と、アイテムのプラグイン owner の --<名前>）
function varsOf(
  tokens: Tokens,
  own: Readonly<Record<string, string>>,
  owner: string,
  shade: "light" | "dark",
): CssVars {
  const table = new Map<string, string>()
  for (const [id, v] of Object.entries(tokens)) {
    table.set(tokenVarName(id), v[shade])
    if (splitId(id).owner === owner) table.set(ownTokenVarName(id), v[shade])
  }
  return name => own[name] ?? table.get(name)
}

const PAPER_VAR = tokenVarName("paper")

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
  owner: string,
  tokens: Tokens,
  own: Readonly<Record<string, string>>,
): AiPaint {
  const vars = { light: varsOf(tokens, own, owner, "light"), dark: varsOf(tokens, own, owner, "dark") }
  return Object.fromEntries(
    Object.entries(def.roles).map(([role, css]) => [role, colorOf(css as string, vars)]),
  ) as AiPaint
}

// テーマの値 tokens の紙の色
const paperOf = (tokens: Tokens): AiColor =>
  colorOf(`var(${PAPER_VAR})`, { light: varsOf(tokens, {}, "", "light"), dark: varsOf(tokens, {}, "", "dark") })

const samePaint = (a: AiPaint, b: AiPaint) => JSON.stringify(a) === JSON.stringify(b)

// 利用者の設定の項目 id の値を引く口
export type UserSetting = (id: string) => unknown

// ページで使った文字の色（本文に書く名前 → #rrggbb。利用者の上書きを重ねる）: ページの中身に {名前: と書いた色だけ
function usedTextColors(catalog: CoreCatalog, page: Page, setting: UserSetting): Record<string, string> {
  const viewer = setting(USER_TEXT_COLORS.id) as TextColorValues
  const written = JSON.stringify(page)
  return Object.fromEntries(
    [...textColorsOf(catalog, page, viewer)]
      .map(([id, hex]) => [textColorRef(id), hex] as const)
      .filter(([ref]) => written.includes(`{${ref}:`)),
  )
}

// アイテムの定義 def のテーマキー（定義のものと、そのプラグインが出したもの。ビューが個別のテーマで置く物）
const ownTokens = (catalog: CoreCatalog, def: ShapeItemDef): TokenDef[] => {
  const owner = splitId(def.id).owner
  return [...def.tokens, ...[...catalog.tokens.values()].filter(t => splitId(t.id).owner === owner)]
}

// 置いたアイテムで描くページ page の描いた色: どの深さの形も、つなぐものも。
// 形の個別のテーマ（定義の themeProp）は、その形と中の形を描くテーマの値を上書きする（ビューが要素に CSS 変数を置き、中の要素が継ぐのと同じ）
export function itemAiColors(catalog: CoreCatalog, page: ItemPage, setting: UserSetting): AiColors {
  const base = pageTokens(catalog, page)
  const tokensOf = new Map<string, Tokens>() // 形の id → その形を描くテーマの値
  const defaults: Record<string, AiPaint> = {}
  const shapes: Record<string, AiPaint> = {}
  const add = (
    id: string,
    item: string,
    def: AiPaintDef<never>,
    tokens: Tokens,
    own: Record<string, string> | undefined,
  ) => {
    const owner = splitId(item).owner ?? ""
    defaults[item] ??= paintOf(def, owner, base, {})
    const paint = paintOf(def, owner, tokens, own ?? {})
    if (!samePaint(paint, defaults[item] as AiPaint)) shapes[id] = paint
  }
  for (const { shape, parent } of walkShapes(page)) {
    const def = shapeDefOf(catalog, shape.item)
    if (def === NO_SHAPE_DEF) continue
    const outer = typeof parent === "string" ? (tokensOf.get(parent) ?? base) : base
    const theme = def.themeProp ? (shape.props as Record<string, unknown>)[def.themeProp] : undefined
    const own =
      typeof theme === "string" ? itemThemeTokens(catalog, page.type, theme, ownTokens(catalog, def)) : NO_ITEM_THEME
    const tokens = own === NO_ITEM_THEME ? outer : { ...outer, ...own }
    tokensOf.set(shape.id, tokens)
    if (def.aiPaint)
      add(shape.id, shape.item, def.aiPaint as AiPaintDef<never>, tokens, def.aiPaint.vars?.(shape) as never)
  }
  for (const c of connectorsOf(page)) {
    const def = catalog.items.get(c.item)
    if (def?.kind !== "connector" || !def.aiPaint) continue
    add(c.id, c.item, def.aiPaint as AiPaintDef<never>, base, def.aiPaint.vars?.(c) as never)
  }
  return { defaults, shapes, paper: paperOf(base), textColors: usedTextColors(catalog, page, setting) }
}

// 置いたアイテムでなく、プレゼンテーションが描く物（木の節や線など）の 1 つ: id と、種類 kind（既定の色をまとめる名前）と、役ごとの描く色の CSS の書き方と、要素に置く CSS 変数
export interface DrawnPaint {
  id: string
  kind: string
  roles: Partial<Record<PaintRole, string>>
  own?: Readonly<Record<string, string>> | undefined
}

// プラグイン owner のプレゼンテーションが描くページ page の描いた色: 種類ごとの既定の色（要素に CSS 変数を置かない色）を 1 回と、それと違う物だけを id ごとに。紙の色と、ページで使う文字の色も
export function drawnAiColors(
  catalog: CoreCatalog,
  page: ItemPage,
  setting: UserSetting,
  owner: string,
  drawn: readonly DrawnPaint[],
): AiColors {
  const base = pageTokens(catalog, page)
  const defaults: Record<string, AiPaint> = {}
  const shapes: Record<string, AiPaint> = {}
  for (const d of drawn) {
    const def = { roles: d.roles }
    defaults[d.kind] ??= paintOf(def, owner, base, {})
    const paint = paintOf(def, owner, base, d.own ?? {})
    if (!samePaint(paint, defaults[d.kind] as AiPaint)) shapes[d.id] = paint
  }
  return { defaults, shapes, paper: paperOf(base), textColors: usedTextColors(catalog, page, setting) }
}
