// 親の縁に付けた形。辺と割合から、通常の形と同じ親基準の左上を求める。
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import type { Point, Rect, Size } from "../../../core/geom"
import { type ItemPage, isShape, type PlacedShape, walkShapes } from "../../../core/placed"
import { roomOf } from "./grow"
import { edgeObstacles, NO_FIGURE, NO_SIZE, placedSize, shapeFigureOf } from "./placed"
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
  const blocked = new Map<string, readonly Rect[]>()
  function settle(s: ShapeData, parent?: ShapeData): ShapeData {
    if (s.shapes) {
      if (s.shapes.some(child => child.edgeAttachment)) {
        const rects = edgeObstacles(catalog, s)
        if (rects.length) blocked.set(s.id, rects)
      }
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
  const items = page.items.map(s => (isShape(s) ? (settle(s) as PlacedShape) : s))
  const next = items.some((s, i) => s !== page.items?.[i]) ? { ...page, items } : page
  if (!blocked.size) return next
  // まず割合どおりに全員を置き、見出しに掛かった形だけを動かす。別の親の縁の形も避ける。
  const occupied = new Map<string, Rect>()
  for (const { shape, at } of walkShapes(next)) {
    if (!shape.edgeAttachment) continue
    const size = placedSize(catalog, shape)
    if (size !== NO_SIZE) occupied.set(shape.id, { ...size, ...at })
  }
  const paper = roomOf(catalog, next)
  function clear(s: ShapeData, origin: Point): ShapeData {
    if (!s.shapes) return s
    const at = { x: origin.x + s.x, y: origin.y + s.y }
    const obstacles = blocked.get(s.id)
    const shapes = s.shapes.map(child => {
      if (!child.edgeAttachment || !obstacles) return clear(child, at)
      const rect = occupied.get(child.id)
      if (!rect || !obstacles.some(r => tooClose(r, { ...rect, x: child.x, y: child.y }, 0))) return child
      const size = placedSize(catalog, s as PlacedShape)
      if (size === NO_SIZE) return child
      occupied.delete(child.id)
      const avoid = [...obstacles, ...Array.from(occupied.values(), r => ({ ...r, x: r.x - at.x, y: r.y - at.y }))]
      const moved = clearEdge(child, child.edgeAttachment, size, rect, avoid, at, paper)
      occupied.set(child.id, { ...rect, x: at.x + moved.x, y: at.y + moved.y })
      return moved
    })
    return shapes.some((c, i) => c !== s.shapes?.[i]) ? { ...s, shapes } : s
  }
  const cleared = items.map(s => (isShape(s) ? clear(s, { x: 0, y: 0 }) : s))
  return cleared.some((s, i) => s !== items[i]) ? { ...next, items: cleared } : next
}

// 空き区間で元の位置に一番近い点は、元の位置を辺に投影した点か、障害物・紙・辺の端に当たる点。
// 候補が無いときは元の形を返し、edgesFit で断る。
function clearEdge(
  child: ShapeData,
  attachment: Attachment,
  size: Size,
  own: Size,
  avoid: Rect[],
  at: Point,
  paper: Size,
) {
  const from = edgePoint(size, attachment)
  const dx = from.x - child.x
  const dy = from.y - child.y
  let best = child
  let distance = Infinity
  for (const side of new Set([attachment.side, "top", "left", "right", "bottom"] as const)) {
    const horizontal = side === "top" || side === "bottom"
    const length = horizontal ? size.w : size.h
    const offsets = horizontal
      ? [0, length, from.x, dx - at.x, paper.w - at.x - own.w + dx]
      : [0, length, from.y, dy - at.y, paper.h - at.y - own.h + dy]
    for (const r of avoid) {
      if (horizontal) offsets.push(r.x - own.w + dx, r.x + r.w + dx)
      else offsets.push(r.y - own.h + dy, r.y + r.h + dy)
    }
    // 端に接する割合を座標に戻すと、丸めでわずかに内側に入ることがある。
    const epsilon = length * Number.EPSILON
    for (const offset of offsets.flatMap(n => [n, n - epsilon, n + epsilon])) {
      if (offset < 0 || offset > length) continue
      const edgeAttachment = { side, ratio: offset / length }
      const p = edgePoint(size, edgeAttachment)
      const d = Math.hypot(p.x - from.x, p.y - from.y)
      if (d >= distance) continue
      const x = p.x - dx
      const y = p.y - dy
      if (!inPaper({ ...own, x: at.x + x, y: at.y + y }, paper)) continue
      if (avoid.some(r => tooClose(r, { ...own, x, y }, 0))) continue
      best = { ...child, edgeAttachment, x, y }
      distance = d
    }
  }
  return best
}
