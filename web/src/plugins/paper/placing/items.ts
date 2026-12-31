// 紙のページに置いたアイテムのドラッグで動かす（データを書き換えず、新しい値を返す）。付け替えは placing/reparent.ts、置く道具の置き先は placing/place-target.ts。置く・押す・消すなどは base（place/items.ts）。
// ページの形は紙の中で、子の形は親の子の領域の中で動かす（base の place/frame.ts の Frame。決まりは同じ）
import {
  type CoreCatalog,
  type Declined,
  findShape,
  type ItemPage,
  NO_ITEM,
  PAGE_ITSELF,
  type PlacedShape,
  type Point,
  type Rect,
  replaceShape,
  type Size,
  walkShapes,
} from "../../../plugin-api"
import {
  CANNOT_PLACE,
  type CANNOT_RESIZE,
  commitChildren,
  declined,
  type Edges,
  edgePoint,
  edgesFit,
  followConnectors,
  frameAround,
  gapOf,
  NO_FRAME,
  NO_SIZE,
  nearestEdge,
  placedAt,
  placedSize,
  resizedBy,
  stretchOf,
  tidyPage,
  toData,
} from "../../base"
import { type Came, clampBy, dragRects, dropManyRects, dropRects, track } from "./drag"
import { stepsToward } from "./spots"

// 位置の引き算に出る浮動小数点の誤差（99.99999999999999 など）を落とした量（線の手直しの点に足すので、整数の点が整数のままになる）
const noiseless = (v: number): number => Math.round(v * 1e6) / 1e6

// アイテム item の辺 edges を、紙の上で by だけ動かした位置と大きさ（比を保つ形は比を保つ。ratio なら、ほかの形も角で比を保つ。変えられなければ CANNOT_RESIZE。base の resizedBy）
export function stretchedBy(
  catalog: CoreCatalog,
  item: PlacedShape,
  edges: Edges,
  by: Point,
  paper: Size,
  ratio = false,
): { x: number; y: number; w: number; h: number } | typeof CANNOT_RESIZE {
  const corner = edges.x !== undefined && edges.y !== undefined
  return resizedBy(
    catalog,
    item,
    edges,
    by,
    paper,
    stretchOf(catalog, item.item, "items") === "ratio" || (ratio && corner),
  )
}

// ドラッグ中のアイテム id の通り道を覚え直す（drag.ts の track）
export function trackDrag(catalog: CoreCatalog, page: ItemPage, id: string, prev: Point, by: Point, came: Came): Came {
  const frame = frameAround(catalog, page, id)
  return frame !== NO_FRAME ? track(frame.rects, id, prev, by, came) : came
}

// ドラッグ中の、同じ Frame のアイテムの四角（drag.ts の dragRects。動かすアイテムと、その場で入れ替えた相手だけが動く）。
// 四角はデータの位置（子の形は親の左上から）。無い形なら null
export function dragging(
  catalog: CoreCatalog,
  page: ItemPage,
  id: string,
  by: Point,
  came: Came,
): Map<string, Rect> | null {
  const frame = frameAround(catalog, page, id)
  if (frame === NO_FRAME) return null
  const found = findShape(page, id)
  if (found !== NO_ITEM && found.shape.edgeAttachment) {
    const near = nearestMove(catalog, page, [id], by, came)
    const next = near && moveItems(catalog, page, [id], near, came)
    const moved = next && next !== CANNOT_PLACE ? findShape(next, id) : found
    const size = placedSize(catalog, found.shape)
    return moved !== NO_ITEM && size !== NO_SIZE
      ? new Map([[id, { x: moved.shape.x, y: moved.shape.y, ...size }]])
      : null
  }
  // 囲みごと動かすときも、縁の形が重なる所には進めない。
  const limited =
    found !== NO_ITEM &&
    found.shape.shapes &&
    walkShapes({ ...page, items: [found.shape] }).some(c => c.shape.edgeAttachment)
      ? (nearestMove(catalog, page, [id], by, came) ?? { x: 0, y: 0 })
      : by
  return toData(frame, dragRects(frame.rects, id, limited, came, frame.paper, gapOf(catalog, page)))
}

// 一緒に動かせる
export const MOVABLE_TOGETHER = "together"

// ページのアイテム ids を一緒に動かせれば（どれも形で、同じ Frame の形。ページの形どうしか、同じ親の子どうし）MOVABLE_TOGETHER。
// 動かせなければ、ページの形でないアイテムか、ほかと違う所にある形を名指す断り
export function movableOrDeclined(
  catalog: CoreCatalog,
  page: ItemPage,
  ids: readonly string[],
): typeof MOVABLE_TOGETHER | Declined {
  const first = ids[0]
  if (first === undefined) return declined("there are no items to move")
  const missing = ids.find(id => findShape(page, id) === NO_ITEM)
  if (missing !== undefined) return declined(`there is no shape ${missing} on the page`)
  const frame = frameAround(catalog, page, first)
  if (frame === NO_FRAME) return declined(`there is no shape ${first} on the page`)
  if (ids.length === 1) return MOVABLE_TOGETHER
  const apart = ids.find(id => !frame.rects.has(id))
  return apart === undefined
    ? MOVABLE_TOGETHER
    : declined(
        `${apart} is not in the same place as ${first}: move together only shapes of the page, or children of the same shape`,
      )
}

// ページのアイテム ids を一緒に動かせるか（movableOrDeclined）
export const movableTogether = (catalog: CoreCatalog, page: ItemPage, ids: readonly string[]): boolean =>
  movableOrDeclined(catalog, page, ids) === MOVABLE_TOGETHER

// ページのアイテム ids（どれも同じ Frame の形）を by だけ動かす（drag.ts。1 つなら入れ替え・向こう側へ寄せる・手前へ戻す、何個かならまとめて手前へ戻す）。
// came はドラッグの通り道で覚えた、相手ごとの先端が来た向き（無ければ始めの位置から見た向き）。無いアイテム・収まらないなら CANNOT_PLACE
export function moveItems(
  catalog: CoreCatalog,
  page: ItemPage,
  ids: readonly string[],
  by: Point,
  came?: Came,
): ItemPage | typeof CANNOT_PLACE {
  const next = movedPage(catalog, page, ids, by, came)
  return next !== CANNOT_PLACE && edgesFit(catalog, next) ? next : CANNOT_PLACE
}

// 縁の上の移動だけは、親の四辺のうち移動先に一番近い辺に合わせる。
function movedPage(
  catalog: CoreCatalog,
  page: ItemPage,
  ids: readonly string[],
  by: Point,
  came?: Came,
): ItemPage | typeof CANNOT_PLACE {
  const found = ids.length === 1 && ids[0] ? findShape(page, ids[0]) : NO_ITEM
  if (found !== NO_ITEM && found.parent !== PAGE_ITSELF && found.shape.edgeAttachment) {
    const parent = findShape(page, found.parent)
    const size = parent === NO_ITEM ? NO_SIZE : placedSize(catalog, parent.shape)
    if (size === NO_SIZE) return CANNOT_PLACE
    const from = edgePoint(size, found.shape.edgeAttachment)
    const { edgeAttachment } = nearestEdge(size, { x: from.x + by.x, y: from.y + by.y })
    const next = replaceShape(page, found.shape.id, s => ({ ...s, edgeAttachment }))
    return next === NO_ITEM ? CANNOT_PLACE : tidyPage(catalog, next)
  }
  const frame = ids[0] !== undefined ? frameAround(catalog, page, ids[0]) : NO_FRAME
  if (frame === NO_FRAME) return CANNOT_PLACE
  // どれも同じ Frame の形（ページの形と子の形、親の違う子は一緒に動かさない）
  if (!ids.every(id => frame.rects.has(id))) return CANNOT_PLACE
  const gap = gapOf(catalog, page)
  const after =
    ids.length === 1
      ? dropRects(frame.rects, ids[0] as string, by, came, frame.paper, gap)
      : dropManyRects(frame.rects, new Set(ids), by, frame.paper, gap)
  if (!after) return CANNOT_PLACE
  // 両端の形が同じだけ動いたつなぐもの（線の手直しなど）も一緒にずらす（大きさの変わった形は、動いたとは見ない）
  const moved = new Map<string, Point>()
  for (const [id, r] of after) {
    const was = frame.rects.get(id)
    if (was && was.w === r.w && was.h === r.h && (was.x !== r.x || was.y !== r.y))
      moved.set(id, { x: noiseless(r.x - was.x), y: noiseless(r.y - was.y) })
  }
  const followed = followConnectors(catalog, page, moved)
  if (frame.parent === PAGE_ITSELF) return tidyPage(catalog, { ...followed, items: placedAt(catalog, followed, after) })
  return commitChildren(catalog, followed, { ...frame, parent: frame.parent }, after)
}

// moveItems が収まらないとき（CANNOT_PLACE）、画面のドラッグを離したときの動かす量: by を紙の端まで切り詰め（clampBy）、それでも収まらなければ、
// 始めの位置へ 1px ずつ（大きい方の軸で数えた歩数。MAX_STEPS まで）戻して、最初に収まる量（stepToward）。決まった手順なので同じ入力なら同じ結果。収まる量が無ければ null
export function nearestMove(
  catalog: CoreCatalog,
  page: ItemPage,
  ids: readonly string[],
  by: Point,
  came?: Came,
): Point | null {
  const frame = ids[0] !== undefined ? frameAround(catalog, page, ids[0]) : NO_FRAME
  if (frame === NO_FRAME) return null
  const to = clampBy(frame.rects, ids, by, frame.paper)
  return stepToward(to, { x: 0, y: 0 }, p => moveItems(catalog, page, ids, p, came) !== CANNOT_PLACE)
}

// 点 from から to へ向けて 1px ずつ（大きい方の軸で数えた歩数。MAX_STEPS まで）寄せて、最初に fits を通す点（from から試す）
export function stepToward(from: Point, to: Point, fits: (p: Point) => boolean): Point | null {
  return stepsToward(from, to).find(fits) ?? null
}

// 形の集まりが占める範囲（紙の上の左上と大きさ）
export function boxOf(catalog: CoreCatalog, shapes: readonly PlacedShape[]): { origin: Point; size: Size } | null {
  const sizes = shapes.map(s => placedSize(catalog, s))
  if (sizes.length === 0 || sizes.some(s => s === NO_SIZE)) return null
  const known = sizes as Size[]
  const origin = { x: Math.min(...shapes.map(s => s.x)), y: Math.min(...shapes.map(s => s.y)) }
  const far = {
    x: Math.max(...shapes.map((s, i) => s.x + (known[i]?.w ?? 0))),
    y: Math.max(...shapes.map((s, i) => s.y + (known[i]?.h ?? 0))),
  }
  return { origin, size: { w: far.x - origin.x, h: far.y - origin.y } }
}
