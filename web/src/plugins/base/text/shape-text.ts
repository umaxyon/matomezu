// 形の文字: 置いた形が持つ文字の全部を、装飾の無いただの文字で。形の定義が拡張ポイントに書き足す textOf から引く（コピーで OS のクリップボードに書く文字など）。
// いくつもの形の文字は、紙の上の位置の順（上から下、縦の範囲が重なって横に並んだ物は左から右）に、空行で区切って並べる。子の形は親の文字のあとに、同じ並べ方で続ける
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import { NO_SHAPE_DEF, shapeDefOf } from "../place/placed"
import { inReadingOrder } from "../place/reading-order"
import { piecesText, shapePieces } from "../search/items"

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 置いた形 item そのものの文字の全部（子の形の文字は含めない）。装飾を外したただの文字で、行は改行で区切る。
    // 書かなければ、定義の search（base の検索。無ければキャプション）の文字の装飾を外し、改行でつないだ物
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
  return piecesText(shapePieces(catalog, shape))
}

// 形の並び shapes（同じ親の中の物。x・y はその親から）とその子の形の文字を、位置の順に空行で区切ってつなぐ（文字の無い形は飛ばす）
export function shapesText(catalog: CoreCatalog, shapes: readonly ShapeData[]): string {
  const texts = (list: readonly ShapeData[]): string[] =>
    inReadingOrder(catalog, list).flatMap(shape => [ownText(catalog, shape), ...texts(shape.shapes ?? [])])
  return texts(shapes)
    .filter(t => t.trim() !== "")
    .join(SHAPE_GAP)
}
