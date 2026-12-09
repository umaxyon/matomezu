// 形の色（color）を塗る CSS 変数: 形の塗りと文字のテーマキー（--shape-fill・--shape-text）を、色の塗りと文字の色（base の colorPaint）で上書きする。線はテーマのまま
import { colorPaint } from "../../base"

export function paintVars(color: string | undefined): Record<string, string> | undefined {
  if (color === undefined) return undefined
  const { fill, ink } = colorPaint(color)
  return { "--shape-fill": fill, ...(ink ? { "--shape-text": ink } : {}) }
}

// 番号の丸の塗り・輪郭・字: 形のテーマキーを、番号の丸の組のテーマキーで置き換える CSS 変数（色 color を当てれば、その上を paintVars が上書きする）
export const NUMBER_CIRCLE_VARS: Record<string, string> = {
  "--shape-fill": "var(--number-circle-fill)",
  "--shape-line": "var(--number-circle-fill)",
  "--shape-text": "var(--number-circle-text)",
}
