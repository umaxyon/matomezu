// 絵の色を塗る CSS 変数: 絵が自分で決める色（Picture の colors）があればテーマキー（--art-fill・--art-line）をその色で、
// 形の色（color）があれば --art-fill を色の塗り（base の colorPaint）で上書きする。明るい所・暗い所はビューの CSS がこの色から作る
import { colorPaint } from "../utils/color"
import type { Picture } from "./picture"

export function paintVars({ colors }: Pick<Picture, "colors">, color: string | undefined) {
  if (!colors && color === undefined) return undefined
  const vars: Record<string, string> = colors ? { "--art-fill": colors.fill, "--art-line": colors.line } : {}
  if (color !== undefined) vars["--art-fill"] = colorPaint(color).fill
  return vars
}
