// テーマの値を決める: 宣言されたテーマキー（TokenDef）ごとに、テーマの上書き → 宣言のテーマごとの値 → 宣言の既定（共通のテーマキー）の順で値を選び、明暗ごとの色にする。
// 代表色はテーマキー palette.<役割> と、その上に置く文字の色 palette.<役割>.ink（明るい塗りには濃い文字、暗い塗りには白）。
// テーマに書かれた値の引き方（writtenValues）は、台帳アセンブルの確かめと同じ読み方にするため core にある。ページのテーマと紙の色から、ページを描く値を決めるのは look.ts
import { HEX, isLight, PALETTE } from "../../../core/color"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ThemeDef, ThemeValue, TokenDef } from "../../../core/def/theme"
import { fail } from "../../../core/errors"
import { type Shades, writtenValues } from "../../../core/theme"

export function shades(value: ThemeValue): Shades {
  if (typeof value === "string") return { light: value, dark: value }
  const one = value.light ?? value.dark ?? ""
  return { light: value.light ?? one, dark: value.dark ?? one }
}

// ページの明暗: 紙の色（土台のテーマキー paper）が明暗で違えば利用者の OS の明暗に従い（"light dark"）、同じなら紙の色の明るさの側で描く
// （明るさを測れない書き方の紙の色も OS に従う）。値は CSS の color-scheme に置ける形
export type PageScheme = "light dark" | "light" | "dark"
export const pageSchemeOf = (paper: Shades | undefined): PageScheme =>
  paper === undefined || paper.light !== paper.dark || !HEX.test(paper.light)
    ? "light dark"
    : isLight(paper.light)
      ? "light"
      : "dark"

// テーマの値 tokens を、ページの明暗 scheme で描く値にする（明暗の決まったページでは、明暗のどちらもその側の値）
export function shadesIn<T extends Readonly<Record<string, Shades>>>(tokens: T, scheme: PageScheme): T {
  if (scheme === "light dark") return tokens
  return Object.fromEntries(
    Object.entries(tokens).map(([id, v]) => [id, { light: v[scheme], dark: v[scheme] }]),
  ) as unknown as T
}

const WHITE = "#ffffff"

// テーマ theme でのテーマキー def の値: テーマの上書き、宣言のテーマごとの値、既定の順
const tokenValue = (theme: ThemeDef, def: TokenDef): ThemeValue =>
  writtenValues(theme, def)[0]?.value ?? ("fallback" in def ? theme.base[def.fallback] : def.value)

// テーマ themeId の、共通のテーマキー・代表色と、テーマキー defs の値（テーマキーの id → 明暗ごとの色）
export function resolveTokens(
  catalog: CoreCatalog,
  themeId: string,
  defs: readonly TokenDef[],
): Record<string, Shades> {
  const theme = catalog.themes.get(themeId)
  if (!theme) return fail("E102", { id: themeId })
  const values: Record<string, Shades> = {}
  for (const [id, v] of Object.entries(theme.base)) values[id] = shades(v)
  const text = shades(theme.base.text)
  // 暗い紙の上でも、明るい塗りには明るい紙で使う濃い文字を置く。じかの色にも共通。
  const ink = isLight(text.light) ? "#1b1b1f" : text.light
  values["light-fill-ink"] = shades(ink)
  for (const name of PALETTE) {
    const color = shades(theme.palette[name])
    values[`palette.${name}`] = color
    values[`palette.${name}.ink`] = {
      light: isLight(color.light) ? ink : WHITE,
      dark: isLight(color.dark) ? ink : WHITE,
    }
  }
  for (const d of defs) values[d.id] = shades(tokenValue(theme, d))
  return values
}
