// 形の文字: 置いた形が持つ文字の全部を、装飾の無いただの文字で。形の定義が拡張ポイントに書き足す textOf から引く（コピーで OS のクリップボードに書く文字など）。
// いくつもの形の文字は、紙の上の位置の順（上から下、縦の範囲が重なって横に並んだ物は左から右）に、空行で区切って並べる。子の形は親の文字のあとに、同じ並べ方で続ける
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import type { PlacedShape } from "../../../core/placed"
import { NO_SHAPE_DEF, NO_SIZE, placedSize, shapeDefOf } from "../place/placed"
import { plainText } from "./rich"

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 置いた形 item そのものの文字の全部（子の形の文字は含めない）。装飾を外したただの文字で、行は改行で区切る。
    // 書かなければ、キャプション（captionProp）の装飾を外した文字。キャプションも無ければ空
    textOf?(item: D): string
  }
}

// 形の間の区切り
const SHAPE_GAP = "\n\n"

// 置いた形 shape そのものの文字（子の形は含めない。機能台帳に無いアイテムは空）
function ownText(catalog: CoreCatalog, shape: ShapeData): string {
  const def = shapeDefOf(catalog, shape.item)
  if (def === NO_SHAPE_DEF) return ""
  if (def.textOf) return def.textOf(shape)
  const caption = def.captionProp ? (shape.props as Record<string, unknown> | undefined)?.[def.captionProp] : undefined
  return typeof caption === "string" ? plainText(caption) : ""
}

// 同じ親の中の形 shapes を、上から下・横に並んだ物は左から右の順にする。行は、縦の範囲が今の行の範囲に重なる間は同じ行
export function inReadingOrder(catalog: CoreCatalog, shapes: readonly ShapeData[]): ShapeData[] {
  const boxes = shapes.map(shape => {
    const size = placedSize(catalog, shape as PlacedShape)
    return { shape, top: shape.y, bottom: shape.y + (size === NO_SIZE ? 0 : size.h) }
  })
  boxes.sort((a, b) => a.top - b.top || a.shape.x - b.shape.x)
  const rows: (typeof boxes)[] = []
  let bottom = Number.NEGATIVE_INFINITY
  for (const box of boxes) {
    const row = rows.at(-1)
    if (row && box.top < bottom) {
      row.push(box)
      bottom = Math.max(bottom, box.bottom)
    } else {
      rows.push([box])
      bottom = box.bottom
    }
  }
  return rows.flatMap(row => row.sort((a, b) => a.shape.x - b.shape.x || a.top - b.top).map(b => b.shape))
}

// 形の並び shapes（同じ親の中の物。x・y はその親から）とその子の形の文字を、位置の順に空行で区切ってつなぐ（文字の無い形は飛ばす）
export function shapesText(catalog: CoreCatalog, shapes: readonly ShapeData[]): string {
  const texts = (list: readonly ShapeData[]): string[] =>
    inReadingOrder(catalog, list).flatMap(shape => [ownText(catalog, shape), ...texts(shape.shapes ?? [])])
  return texts(shapes)
    .filter(t => t.trim() !== "")
    .join(SHAPE_GAP)
}
