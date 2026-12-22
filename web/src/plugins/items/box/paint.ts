// 箱の色（color）を塗る CSS 変数: 箱の塗りと文字のテーマキー（--box-fill・--box-text）を、色の塗りと文字の色（base の colorPaint）で上書きする。内包ボックスの枠線だけのときは線に色を当て、文字はテーマのまま
import { colorPaint } from "../../base"
import type { BoxShape } from "./box"

export function paintVars(
  color: string | undefined,
  fillMode?: BoxShape["props"]["fillMode"],
): Record<string, string> | undefined {
  if (fillMode === "outline") {
    return {
      "--box-fill": "transparent",
      "--box-line": color === undefined ? "var(--box-text)" : colorPaint(color).fill,
    }
  }
  if (color === undefined) return undefined
  const { fill, ink } = colorPaint(color)
  return { "--box-fill": fill, ...(ink ? { "--box-text": ink } : {}) }
}
