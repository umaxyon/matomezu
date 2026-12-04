// 形の読む順: 紙の上の位置の順（上から下、縦の範囲が重なって横に並んだ物は左から右）。形の文字（shape-text）と検索（search/items）が並べるのに使う
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import type { PlacedShape } from "../../../core/placed"
import { NO_SIZE, placedSize } from "./placed"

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
