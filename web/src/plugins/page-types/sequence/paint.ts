// ライフラインの色（color）を塗る CSS 変数: 名前の箱の塗りと字のテーマキーを、色の塗りと字の色（base の colorPaint）で上書きする
import { type CoreCatalog, NO_PAGE, type ShapeData } from "../../../plugin-api"
import { colorPaint } from "../../base"
import { pictureProps } from "./picture"

export function headPaint(color: string | undefined): Record<string, string> | undefined {
  if (color === undefined) return undefined
  const { fill, ink } = colorPaint(color)
  return { "--sequence-name-fill": fill, ...(ink ? { "--sequence-name-text": ink } : {}) }
}

// 箱の代わりに描くシェイプの絵の色を塗る CSS 変数（AI に見せる色に使う）: そのシェイプの定義が、項目の値 props で当てる物（絵が自分で決める色も入る）
export function picturePaint(
  catalog: CoreCatalog,
  shape: string,
  color: string | undefined,
): Readonly<Record<string, string>> {
  const def = catalog.items.get(shape)
  const props = pictureProps(catalog, shape, color)
  if (def?.kind !== "shape" || !props) return {}
  const drawn: ShapeData = { id: shape, item: shape, x: 0, y: 0, props }
  return def.aiPaint?.vars?.(drawn, { page: () => NO_PAGE }) ?? {}
}
