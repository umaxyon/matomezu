// Frame（形を並べる所）: ページの形は紙の中に、子の形は親の子の領域の中に並べる（紙に収める決まりを、親の中にも同じにかける）。
// Frame の中の四角は Frame の左上から。子の領域は右と下へ限りが無く（親が子に合わせて育つ）、縮めはしない
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import type { Point, Rect, Size } from "../../../core/geom"
import {
  findShape,
  type ItemPage,
  NO_ITEM,
  PAGE_ITSELF,
  type PlacedShape,
  replaceShape,
  type ShapeParent,
  shapesOf,
} from "../../../core/placed"
import { roomOf } from "./grow"
import { CANNOT_PLACE, gapOf, replacePushing, rootOf, tidyPage } from "./items"
import { NEST_PADDING, NO_SHAPE_DEF, NO_SIZE, placedSize, rectsOf, shapeDefOf } from "./placed"
import { GAP, inPaper, newClash, placePlans, pushFrom, tooClose } from "./push"

// 子の領域の大きさ（右と下へ限りが無い）
export const CHILD_AREA: Size = { w: Number.POSITIVE_INFINITY, h: Number.POSITIVE_INFINITY }

export interface Frame {
  parent: ShapeParent // 子の領域の持ち主の形の id（ページなら PAGE_ITSELF）
  origin: Point // Frame の左上（データの位置 = Frame の中の位置 + origin。ページは紙の左上）
  paper: Size // Frame の大きさ
  rects: Map<string, Rect> // Frame の中の形の四角（Frame の左上から。大きさの分からない形は入れない）
}

// 子の形を持つ形の、子の領域の左上（形の左上から）
export function childOrigin(catalog: CoreCatalog, shape: PlacedShape): Point {
  const def = shapeDefOf(catalog, shape.item)
  return (def !== NO_SHAPE_DEF && def.childOrigin?.(shape as ShapeData)) || { x: NEST_PADDING, y: NEST_PADDING }
}

// 親の子の四角（子の領域の左上から）
function childRects(catalog: CoreCatalog, parent: PlacedShape, origin: Point): Map<string, Rect> {
  const rects = new Map<string, Rect>()
  for (const c of (parent.shapes ?? []) as PlacedShape[]) {
    if (c.edgeAttachment) continue
    const size = placedSize(catalog, c)
    if (size !== NO_SIZE) rects.set(c.id, { x: c.x - origin.x, y: c.y - origin.y, ...size })
  }
  return rects
}

// Frame が無い（無い形）
export const NO_FRAME = "none"

// ページ page の、親 parent の子の領域の Frame（PAGE_ITSELF ならページの紙。可変ページは、空きの印刷区画を含めた広さ。roomOf）。無い形なら NO_FRAME
export function frameOf(catalog: CoreCatalog, page: ItemPage, parent: ShapeParent): Frame | typeof NO_FRAME {
  if (parent === PAGE_ITSELF) {
    const paper = roomOf(catalog, page)
    return { parent, origin: { x: 0, y: 0 }, paper, rects: rectsOf(catalog, page) }
  }
  const found = findShape(page, parent)
  if (found === NO_ITEM) return NO_FRAME
  const shape = found.shape
  const origin = childOrigin(catalog, shape)
  return { parent, origin, paper: CHILD_AREA, rects: childRects(catalog, shape, origin) }
}

// ページ page で、形 id が並ぶ Frame（ページの形なら紙、子の形なら親の子の領域）。無い形なら NO_FRAME
export function frameAround(catalog: CoreCatalog, page: ItemPage, id: string): Frame | typeof NO_FRAME {
  const found = findShape(page, id)
  return found !== NO_ITEM ? frameOf(catalog, page, found.parent) : NO_FRAME
}

// Frame の中の四角を、データの位置にしたもの（Frame の左上を足す）
export const toData = (frame: Frame, rects: ReadonlyMap<string, Rect>): Map<string, Rect> =>
  new Map([...rects].map(([id, r]) => [id, { ...r, x: r.x + frame.origin.x, y: r.y + frame.origin.y }]))

// 子の領域の Frame の四角 after を、親の子の位置にしたページ。put の形は、同じ id の子と置き換えるか、末尾に足す（位置は after から）。
// 親は子に合わせて育ち、一番上の祖先でページの形を押す（replaceShapePushing）。無い親・紙に収まらないなら CANNOT_PLACE
export function commitChildren(
  catalog: CoreCatalog,
  page: ItemPage,
  frame: Frame & { parent: string },
  after: ReadonlyMap<string, Rect>,
  put: readonly PlacedShape[] = [],
): ItemPage | typeof CANNOT_PLACE {
  const at = (s: PlacedShape): PlacedShape => {
    const r = after.get(s.id)
    return r ? { ...s, x: r.x + frame.origin.x, y: r.y + frame.origin.y } : s
  }
  return replaceShapePushing(catalog, page, frame.parent, parent => {
    const now = (parent.shapes ?? []) as PlacedShape[]
    const kept = now.map(c => at(put.find(p => p.id === c.id) ?? c))
    const added = put.filter(p => !now.some(c => c.id === p.id)).map(at)
    return { ...parent, shapes: [...kept, ...added] } as PlacedShape
  })
}

// 子が子の領域の左上より左や上にある形を、子の並びを崩さずに右や下へずらした形（本文が伸びて子の領域が下がったときなど）。ずらさなくてよければそのまま
export function settleChildren(catalog: CoreCatalog, shape: PlacedShape): PlacedShape {
  if (!shape.shapes?.length) return shape
  const origin = childOrigin(catalog, shape)
  const children = shape.shapes as PlacedShape[]
  const inside = children.filter(c => !c.edgeAttachment)
  const dx = Math.max(0, origin.x - Math.min(...inside.map(c => c.x)))
  const dy = Math.max(0, origin.y - Math.min(...inside.map(c => c.y)))
  if (dx === 0 && dy === 0) return shape
  return {
    ...shape,
    shapes: children.map(c => (c.edgeAttachment ? c : { ...c, x: c.x + dx, y: c.y + dy })),
  } as PlacedShape
}

// 形 shape を、形 parent の子の領域に置いたページ（at は親の左上から。子の領域より左や上なら、子の領域の左上へ寄せる）。
// 重なった子は右へ、駄目なら（親が紙に収まらないときも）下へ押す（紙に置くときと同じ）。無い親・紙に収まらないなら CANNOT_PLACE
export function placeChild(
  catalog: CoreCatalog,
  page: ItemPage,
  parent: string,
  shape: PlacedShape,
  at: Point,
): ItemPage | typeof CANNOT_PLACE {
  const frame = frameOf(catalog, page, parent)
  const size = placedSize(catalog, shape)
  if (frame === NO_FRAME || size === NO_SIZE) return CANNOT_PLACE
  const rect = { x: Math.max(0, at.x - frame.origin.x), y: Math.max(0, at.y - frame.origin.y), ...size }
  // 押し方を順に試し、親が育って紙に収まる最初の物（右へ押して親が紙からはみ出すなら、下へ押す）
  for (const after of placePlans(frame.rects, shape.id, rect, frame.paper, undefined, gapOf(catalog, page))) {
    const next = commitChildren(catalog, page, { ...frame, parent }, after, [shape])
    if (next !== CANNOT_PLACE) return next
  }
  return CANNOT_PLACE
}

// 子の形を next に置き換え、近づきすぎた兄弟を親の中で押してどけたページ（縮めない）。子の領域より左や上・押せない・紙に収まらないなら CANNOT_PLACE
export function replaceChild(catalog: CoreCatalog, page: ItemPage, next: PlacedShape): ItemPage | typeof CANNOT_PLACE {
  const frame = frameAround(catalog, page, next.id)
  const size = placedSize(catalog, next)
  if (frame === NO_FRAME || frame.parent === PAGE_ITSELF || size === NO_SIZE) return CANNOT_PLACE
  if (next.edgeAttachment) return commitChildren(catalog, page, { ...frame, parent: frame.parent }, frame.rects, [next])
  const rect = { x: next.x - frame.origin.x, y: next.y - frame.origin.y, ...size }
  if (!inPaper(rect, frame.paper)) return CANNOT_PLACE
  const gap = gapOf(catalog, page)
  const after = pushFrom(frame.rects, next.id, rect, frame.paper, undefined, gap)
  if (!after || newClash(frame.rects, after, gap)) return CANNOT_PLACE
  return commitChildren(catalog, page, { ...frame, parent: frame.parent }, after, [next])
}

// Frame の中に置ける空きが無い
export const NO_SPOT = "none"

// Frame の中で、大きさ size の形を置ける空き（Frame の左上から）。格子で探す: 目の大きさは、兄弟と置く形の一番大きい幅・高さに間隔（GAP）を足したもの、
// 列の数は兄弟と置く形の数の平方根（切り上げ。限りのある Frame は入る数まで）。子の領域の左上から左→右・上→下に目を当て、兄弟に近づきすぎず、
// fits が通す最初の目（fits は呼ぶ側の確かめ。置いてもほかの形を動かさないかなど）。子の領域は右と下へ限りが無い（親が育つ）。入る目が無ければ NO_SPOT
export function freeSpotIn(
  frame: Frame,
  size: Size,
  fits: (at: Point) => boolean = () => true,
): Point | typeof NO_SPOT {
  const sibs = [...frame.rects.values()]
  const cw = Math.max(size.w, ...sibs.map(r => r.w)) + GAP
  const ch = Math.max(size.h, ...sibs.map(r => r.h)) + GAP
  let cols = Math.max(1, Math.ceil(Math.sqrt(sibs.length + 1)))
  if (Number.isFinite(frame.paper.w)) cols = Math.max(1, Math.min(cols, Math.floor((frame.paper.w + GAP) / cw)))
  // 当てる目の数の上限（兄弟 1 つが近づきすぎる目は 4 つまでなので、兄弟の 4 倍より多く当てれば、近づかない目はどこかにある）
  const rows = 4 * sibs.length + 2
  for (let i = 0; i < rows * cols; i++) {
    const at = { x: (i % cols) * cw, y: Math.floor(i / cols) * ch }
    const rect = { ...at, ...size }
    if (!inPaper(rect, frame.paper)) {
      if (at.y + size.h > frame.paper.h) return NO_SPOT
      continue
    }
    if (!sibs.some(r => tooClose(rect, r, GAP)) && fits(at)) return at
  }
  return NO_SPOT
}

// ページのどの深さの形 id も f の返す形に置き換え、近づきすぎた相手を押してどける（縮めない）。子の形なら、親の中で兄弟を押し、育った親が
// その親の中で兄弟を押す、を一番上の祖先まで続け（frame.ts の replaceChild）、一番上の祖先はページの形を押す（replacePushing）。
// f が NO_ITEM を返せば子孫ごと除く（祖先は縮むだけなので押さない）。無い形・はみ出す・押した相手が紙に収まらないなら CANNOT_PLACE
export function replaceShapePushing(
  catalog: CoreCatalog,
  page: ItemPage,
  id: string,
  f: (shape: PlacedShape) => PlacedShape | typeof NO_ITEM,
): ItemPage | typeof CANNOT_PLACE {
  const found = findShape(page, id)
  if (found !== NO_ITEM && found.parent !== PAGE_ITSELF) {
    const changed = f(found.shape)
    if (changed !== NO_ITEM) return replaceChild(catalog, page, changed)
  }
  const root = rootOf(page, id)
  if (root === null) return CANNOT_PLACE
  const next = replaceShape(page, id, f)
  if (next === NO_ITEM) return CANNOT_PLACE
  const grown = shapesOf(next).find(s => s.id === root)
  return grown ? replacePushing(catalog, page, grown, false) : tidyPage(catalog, next)
}

// 形 next を、ページの形なら置き換えて紙の中で押し（replacePushing。shrink なら押した列を縮める）、子の形なら置き換えて親の中で押す（縮めない。replaceChild）。
// どちらも、子の領域より左や上に来た子は、並びを崩さずに右や下へずらす（本文が伸びたときなど。settleChildren）
export function replaceAnywhere(
  catalog: CoreCatalog,
  page: ItemPage,
  next: PlacedShape,
  shrink: boolean,
): ItemPage | typeof CANNOT_PLACE {
  const found = findShape(page, next.id)
  if (found === NO_ITEM) return CANNOT_PLACE
  const parent = found.parent
  const settled = settleChildren(catalog, next)
  return parent === PAGE_ITSELF ? replacePushing(catalog, page, settled, shrink) : replaceChild(catalog, page, settled)
}
