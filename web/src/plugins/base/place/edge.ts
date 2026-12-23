// 親の縁に付けた形。辺と割合から、通常の形と同じ親基準の左上を求める。
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import type { Point, Rect, Size } from "../../../core/geom"
import { type ItemPage, isShape, type PlacedShape, walkShapes } from "../../../core/placed"
import { roomOf } from "./grow"
import { NO_FIGURE, NO_SIZE, placedSize, shapeFigureOf } from "./placed"
import { inPaper, tooClose } from "./push"

type Attachment = NonNullable<ShapeData["edgeAttachment"]>

// 上下は左から、左右は上から測る。角では両方の辺の端が同じ点になる。
export function edgePoint(size: Size, { side, ratio }: Attachment): Point {
  return {
    x: size.w * (side === "left" ? 0 : side === "right" ? 1 : ratio),
    y: size.h * (side === "top" ? 0 : side === "bottom" ? 1 : ratio),
  }
}

export function nearestEdge(size: Size, at: Point) {
  const fraction = (n: number, len: number) => Math.max(0, Math.min(1, n / len))
  const candidates = (["top", "right", "bottom", "left"] as const).map(side => {
    const ratio = side === "top" || side === "bottom" ? fraction(at.x, size.w) : fraction(at.y, size.h)
    const edgeAttachment = { side, ratio }
    const point = edgePoint(size, edgeAttachment)
    return { edgeAttachment, point, distance: Math.hypot(at.x - point.x, at.y - point.y) }
  })
  return candidates.reduce((a, b) => (a.distance <= b.distance ? a : b))
}

// 名前のある絵は名前を除いた中心で合わせる。親は縁の子を採寸しないので循環しない。
export function settleEdges<P extends ItemPage>(catalog: CoreCatalog, page: P): P {
  if (!page.items?.some(s => isShape(s) && s.shapes)) return page
  function settle(s: ShapeData, parent?: ShapeData): ShapeData {
    if (s.shapes) {
      const shapes = s.shapes.map(child => settle(child, s))
      return shapes.some((c, i) => c !== s.shapes?.[i]) ? { ...s, shapes } : s
    }
    if (!parent || !s.edgeAttachment) return s
    const size = placedSize(catalog, parent as PlacedShape)
    const own = placedSize(catalog, s as PlacedShape)
    if (size === NO_SIZE || own === NO_SIZE) return s
    const figure = shapeFigureOf(catalog, s as PlacedShape)
    const r = figure === NO_FIGURE ? { ...own, x: 0, y: 0 } : figure.rect
    const p = edgePoint(size, s.edgeAttachment)
    const x = p.x - r.x - r.w / 2
    const y = p.y - r.y - r.h / 2
    return x === s.x && y === s.y ? s : { ...s, x, y }
  }
  const items = page.items.map(s => (isShape(s) ? settle(s) : s))
  return items.some((s, i) => s !== page.items?.[i]) ? { ...page, items } : page
}

// 箱は押さない。別の親に付いた形も含め、縁に付けた形どうしと紙の端を確かめる。
export function edgesFit(catalog: CoreCatalog, page: ItemPage): boolean {
  const occupied: Rect[] = []
  let paper: Size | undefined
  for (const { shape, at } of walkShapes(page)) {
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
