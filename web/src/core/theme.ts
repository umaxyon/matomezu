// テーマに書かれた値: 明暗ごとの色の形（Shades）と、テーマキーに書かれた値の引き方（writtenValues。台帳アセンブルの確かめと、base が値を決めるときに読む）。
// テーマの値を決めるのは base（plugins/base/book-look/tokens.ts の resolveTokens）

import { HEX, isLight } from "./color"
import type { ThemeDef, ThemeValue, TokenDef } from "./def/theme"
import { splitId } from "./names"

// 明暗ごとに決めた色（明暗で同じなら、どちらも同じ色）
export interface Shades {
  light: string
  dark: string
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

// テーマ theme でテーマキー def に書かれた値（引く順: テーマの上書き、宣言のテーマごとの値）。どちらも無ければ空。
// by は書いた者: テーマの上書きはテーマのプラグイン、宣言のテーマごとの値はテーマキーを宣言したプラグイン（値の誤りの warning はその者のもの）
export const writtenValues = (theme: ThemeDef, def: TokenDef): { value: ThemeValue; by: string }[] => {
  const own = theme.tokens?.[def.id]
  const declared = (def.themeValues as Readonly<Record<string, ThemeValue>> | undefined)?.[theme.id]
  return [
    ...(own === undefined ? [] : [{ value: own, by: splitId(theme.id).owner ?? "" }]),
    ...(declared === undefined ? [] : [{ value: declared, by: splitId(def.id).owner ?? "" }]),
  ]
}
