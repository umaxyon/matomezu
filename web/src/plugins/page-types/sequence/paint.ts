// ライフラインの色（color）を塗る CSS 変数: 名前の箱の塗りと字のテーマキーを、色の塗りと字の色（base の colorPaint）で上書きする
import { colorPaint } from "../../base"

export function headPaint(color: string | undefined): Record<string, string> | undefined {
  if (color === undefined) return undefined
  const { fill, ink } = colorPaint(color)
  return { "--sequence-name-fill": fill, ...(ink ? { "--sequence-name-text": ink } : {}) }
}
