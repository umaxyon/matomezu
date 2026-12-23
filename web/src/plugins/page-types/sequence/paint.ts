// ライフラインの色（color）を塗る CSS 変数: 名前の箱の塗りと字のテーマキーを、色の塗りと字の色（base の colorPaint）で上書きする
import { colorPaint } from "../../base"

export function headPaint(color: string | undefined): Record<string, string> | undefined {
  if (color === undefined) return undefined
  const { fill, ink } = colorPaint(color)
  return { "--sequence-name-fill": fill, ...(ink ? { "--sequence-name-text": ink } : {}) }
}

// 箱の代わりに描くシェイプの絵の色を塗る CSS 変数（AI に見せる色に使い、base の defineArt の塗り方に合わせる。描くときは、シェイプのビューが同じように塗る）
export const picturePaint = (color: string | undefined): Record<string, string> =>
  color === undefined ? {} : { "--art-fill": colorPaint(color).fill }
