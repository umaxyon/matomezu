// 物に付ける色の書き方: テーマの代表色の名前か、じかの色（#rrggbb）。代表色はどのテーマでもそのテーマの色で描く

import { z } from "zod"
import { HEX, isLight, PALETTE, type PaletteName } from "../../../core/color"
import { themeVar } from "./theme-var"

// 値 v が、テーマの代表色の名前か
export const isPaletteName = (v: unknown): v is PaletteName =>
  typeof v === "string" && (PALETTE as readonly string[]).includes(v)

export const ColorSchema = z.union([z.enum(PALETTE), z.string().regex(HEX)])

// 塗りや文字の色の元: テーマキー（id）の値か、じかの色（#rrggbb）
export type ColorSource = { token: string } | { hex: string }

// 色 color で塗るときの、塗りの色と、その上の文字の色の元。
// 代表色の名前は、テーマの代表色のテーマキー（palette.<役割>）とその上の文字の色を指す（テーマを変えれば色も変わる）。
// #rrggbb はその色で塗り、暗い色なら文字を白にする（明るい色なら ink は無く、テーマの文字の色のまま）
export function colorSources(color: string): { fill: ColorSource; ink?: ColorSource } {
  if (isPaletteName(color)) return { fill: { token: `palette.${color}` }, ink: { token: `palette.${color}.ink` } }
  return isLight(color) ? { fill: { hex: color } } : { fill: { hex: color }, ink: { hex: "#ffffff" } }
}

// 色の元の、CSS の値（テーマキーは CSS 変数）
const cssOf = (source: ColorSource): string => ("token" in source ? themeVar(source.token) : source.hex)

// 色 color で塗るときの、塗りの色と、その上の文字の色（CSS の値。colorSources）。各ビューは自分のテーマキーの CSS 変数に当てる
export function colorPaint(color: string): { fill: string; ink?: string } {
  const { fill, ink } = colorSources(color)
  return ink ? { fill: cssOf(fill), ink: cssOf(ink) } : { fill: cssOf(fill) }
}
