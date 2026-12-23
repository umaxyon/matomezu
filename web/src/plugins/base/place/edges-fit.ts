import type { CoreCatalog } from "../../../core/core-catalog"
import type { Rect, Size } from "../../../core/geom"
import { type ItemPage, type PlacedShape, walkShapes } from "../../../core/placed"
import { roomOf } from "./grow"
import { edgeObstacles, NO_SIZE, placedSize } from "./placed"
import { inPaper, tooClose } from "./push"

// 箱は押さない。別の親に付いた形も含め、縁に付けた形どうしと紙の端を確かめる。
export function edgesFit(catalog: CoreCatalog, page: ItemPage): boolean {
  const occupied: Rect[] = []
  let paper: Size | undefined
  for (const { shape, at } of walkShapes(page)) {
    if (shape.shapes?.some(c => c.edgeAttachment)) {
      const obstacles = edgeObstacles(catalog, shape)
      for (const child of shape.shapes) {
        if (!child.edgeAttachment || !obstacles.length) continue
        const size = placedSize(catalog, child as PlacedShape)
        if (size !== NO_SIZE && obstacles.some(r => tooClose(r, { ...size, x: child.x, y: child.y }, 0))) return false
      }
    }
    if (!shape.edgeAttachment) continue
    const size = placedSize(catalog, shape)
    if (size === NO_SIZE) continue
    const rect = { ...at, ...size }
    paper ??= roomOf(catalog, page)
    if (!inPaper(rect, paper) || occupied.some(r => tooClose(r, rect, 0))) return false
    occupied.push(rect)
  }
  return true
}
