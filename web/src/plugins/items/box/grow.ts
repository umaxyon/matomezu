// ブロックが変わった箱の大きさ: 横は、最初のブロックの最初の行が 20 字まで見える幅（placedWidth）まで広げるが、右にある形は押さない
// （同じ所に並ぶ形のうち、縦に重なって右にある一番近い形の手前の間隔まで。紙の右の端まで）。届かない分は折り返す。
// 縦は、ブロックが全部見える高さまで伸ばし、下の形は押す（押すのはページに置き直す側。base の replaceAnywhere）。どちらも縮めない
import type { CoreCatalog, ItemPage, PlacedShape } from "../../../plugin-api"
import { frameAround, gapOf, NO_FRAME, NO_SIZE, placedSize } from "../../base"
import type { BoxShape } from "./box"
import { headHeight, placedWidth } from "./size"

// ページ page の箱 box を、ブロックの並び blocks と項目 props（無ければ箱のまま）にして大きさを合わせた形（box は変える前の、ページにある形。字は props で測る）
export function fitBlocks(
  catalog: CoreCatalog,
  page: ItemPage,
  box: PlacedShape & BoxShape,
  blocks: NonNullable<BoxShape["blocks"]>,
  props: BoxShape["props"] = box.props,
): PlacedShape {
  const next = { ...box, blocks, props } as PlacedShape & BoxShape
  const size = placedSize(catalog, box)
  const frame = frameAround(catalog, page, box.id)
  if (size === NO_SIZE || frame === NO_FRAME) return next
  const gap = gapOf(catalog, page)
  const x = box.x - frame.origin.x
  const y = box.y - frame.origin.y
  // 右に広げられる限り: 縦に重なって右にある形の手前の間隔と、紙の右の端
  let limit = frame.paper.w - x
  for (const [id, r] of frame.rects) {
    if (id === box.id || r.x < x + size.w || r.y >= y + size.h || r.y + r.h <= y) continue
    limit = Math.min(limit, r.x - gap(box.id, id) - x)
  }
  const w = Math.max(size.w, Math.min(placedWidth(blocks, props), limit))
  const h = Math.max(size.h, headHeight(blocks, w, props))
  return { ...next, w, h }
}
