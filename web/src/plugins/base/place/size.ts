// 置いた形の大きさ: 置く前の大きさと一番小さい大きさ、辺をつかんで変えた大きさ、キャプションが見える所まで広げる大きさ、編集で縮めてよい下限
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ShapeData, ShapeItemDef } from "../../../core/def/item"
import type { Point, Rect, Size } from "../../../core/geom"
import { type ItemPage, type PlacedShape, shapesOf } from "../../../core/placed"
import { settingsAt } from "../book-settings"
import type { Align } from "../text/text-fields"
import { roomOf } from "./grow"
import {
  childrenSize,
  figureResizable,
  NO_FIGURE,
  NO_SHAPE_DEF,
  NO_SIZE,
  placedSize,
  shapeDefOf,
  shapeFigureOf,
} from "./placed"
import type { Floors } from "./push"

// 置く前のアイテムの大きさ（定義の大きさ。表に無いアイテムと、大きさを持たないアイテムは NO_SIZE）
export function itemSize(catalog: CoreCatalog, item: string): Size | typeof NO_SIZE {
  const def = shapeDefOf(catalog, item)
  return def === NO_SHAPE_DEF ? NO_SIZE : def.size
}

// 大きさを変えられるアイテムの、一番小さい大きさ（変えられないアイテムは NO_SIZE）
export function minSize(catalog: CoreCatalog, item: PlacedShape): Size | typeof NO_SIZE {
  const def = shapeDefOf(catalog, item.item)
  return def === NO_SHAPE_DEF ? NO_SIZE : (def.min ?? NO_SIZE)
}

// 一番小さい大きさ min（無ければ今の大きさ size）
const settledMin = (min: Size | typeof NO_SIZE, size: Size): Size => (min === NO_SIZE ? size : min)

// キャプションが切れずに見える幅（編集で縮めてよい横の下限と、キャプションで広げる幅。表に無いアイテムは 0）
const captionWidth = (catalog: CoreCatalog, item: PlacedShape): number => {
  const def = shapeDefOf(catalog, item.item)
  return def !== NO_SHAPE_DEF ? (def.captionWidth?.(item) ?? def.size.w) : 0
}

// キャプションが切れずに見える高さ（定義の captionHeight。無ければ null で、縦にはキャプションで広げない）
const captionHeight = (catalog: CoreCatalog, item: PlacedShape): number | null => {
  const def = shapeDefOf(catalog, item.item)
  return def !== NO_SHAPE_DEF ? (def.captionHeight?.(item) ?? null) : null
}

// つかんだ辺（x は左か右、y は上か下。角なら両方）
export interface Edges {
  x?: "left" | "right"
  y?: "top" | "bottom"
  figure?: true // ピクトを持つ形の、ピクトの角（ピクトの大きさを変える。figureStretchedBy）
}

// 大きさを変えられない（resizedBy）
export const CANNOT_RESIZE = "cannot"

// 形 item を大きさ wanted にした形: 大きさを項目に写す形（定義の resizedTo）は項目に写して w・h を書かず（大きさは写した項目から決まる）、ほかは w・h を書く
export function sizedTo(catalog: CoreCatalog, item: PlacedShape, wanted: Size): PlacedShape {
  const def = shapeDefOf(catalog, item.item)
  return def !== NO_SHAPE_DEF && def.resizedTo
    ? (def.resizedTo(item as ShapeData, wanted) as PlacedShape)
    : { ...item, w: wanted.w, h: wanted.h }
}

// 大きさを項目に写す形か（定義の resizedTo を持つ）
export const writesSize = (catalog: CoreCatalog, item: string): boolean => {
  const def = shapeDefOf(catalog, item)
  return def !== NO_SHAPE_DEF && def.resizedTo !== undefined
}

// 幅と高さの割合のうち、大きく変わった方
const furtherOf = (fw: number, fh: number): number => (Math.abs(fw - 1) >= Math.abs(fh - 1) ? fw : fh)

// 辺をつかんで、紙の上で by だけ動かしたときの左上と大きさ。つかんでいない辺はそのまま。
// 一番小さい大きさより小さくせず（子を持つ形は、子がみな入る大きさより小さくしない）、紙の外へは広げない（変えられないアイテムは CANNOT_RESIZE）。
// ratio なら、つかめるのは角だけで（辺なら CANNOT_RESIZE）、向かいの角を止めて幅と高さの比を保つ（幅と高さのうち、大きく変わった方の割合に合わせる）。
// 大きさを項目に写す形（定義の resizedTo）は、写した項目から決まる大きさにする（離したあとの大きさと同じ）
export function resizedBy(
  catalog: CoreCatalog,
  item: PlacedShape,
  edges: Edges,
  by: Point,
  paper: Size,
  ratio = false,
): { x: number; y: number; w: number; h: number } | typeof CANNOT_RESIZE {
  const own = minSize(catalog, item)
  const size = placedSize(catalog, item)
  if (own === NO_SIZE || size === NO_SIZE) return CANNOT_RESIZE
  // 大きさを項目に写す形（定義の resizedTo）の、大きさ wanted に写した項目から決まる大きさ（写さない形は NO_SIZE）
  const written = (wanted: Size) =>
    writesSize(catalog, item.item) ? placedSize(catalog, sizedTo(catalog, item, wanted)) : NO_SIZE
  const children = childrenSize(catalog, item)
  const min = children ? { w: Math.max(own.w, children.w), h: Math.max(own.h, children.h) } : own
  if (ratio) {
    if (!edges.x || !edges.y) return CANNOT_RESIZE
    const right = edges.x === "right"
    const bottom = edges.y === "bottom"
    // 止めた角から紙の端までの広さ
    const room = { w: right ? paper.w - item.x : item.x + size.w, h: bottom ? paper.h - item.y : item.y + size.h }
    // 幅と高さのうち、大きく変わった方の割合に合わせる（横だけ・縦だけに引いても変わる）
    const fw = (size.w + (right ? by.x : -by.x)) / size.w
    const fh = (size.h + (bottom ? by.y : -by.y)) / size.h
    const grown = furtherOf(fw, fh)
    const f = Math.min(Math.max(grown, min.w / size.w, min.h / size.h), room.w / size.w, room.h / size.h)
    const wanted = { w: size.w * f, h: size.h * f }
    const next = writesSize(catalog, item.item) ? written(wanted) : wanted
    if (next === NO_SIZE) return CANNOT_RESIZE
    return {
      x: right ? item.x : item.x + size.w - next.w,
      y: bottom ? item.y : item.y + size.h - next.h,
      w: next.w,
      h: next.h,
    }
  }
  const span = (start: number, len: number, d: number, side: "start" | "end" | undefined, lo: number, max: number) => {
    if (side === "end") return { at: start, len: Math.min(Math.max(len + d, lo), max - start) }
    if (side !== "start") return { at: start, len }
    const end = start + len
    const at = Math.max(Math.min(start + d, end - lo), 0)
    return { at, len: end - at }
  }
  const h = span(item.x, size.w, by.x, edges.x && (edges.x === "left" ? "start" : "end"), min.w, paper.w)
  const v = span(item.y, size.h, by.y, edges.y && (edges.y === "top" ? "start" : "end"), min.h, paper.h)
  const rect = { x: h.at, y: v.at, w: h.len, h: v.len }
  // 大きさを項目に写す形は、写した項目から決まる大きさにし、つかんでいない側の辺を止める
  const next = written(rect)
  if (next === NO_SIZE) return rect
  return {
    x: edges.x === "left" ? item.x + size.w - next.w : rect.x,
    y: edges.y === "top" ? item.y + size.h - next.h : rect.y,
    w: next.w,
    h: next.h,
  }
}

// 中身を変えた形 next の大きさ: キャプションの項目（定義の captionProp）が変わって、キャプションが見える幅（20 字まで）より狭ければ、そこまで広げる。
// 文字を縦に置く形（定義の captionHeight を持つ形）は、見える高さまで縦にも広げる。
// 広げる向きはページのタイプの growFrom（無ければ左・上を保って右・下へ。center なら真ん中を保って両側へ）で、紙からははみ出さない。
// 狭めはしない。キャプションが変わらないか、captionProp の無い形ならそのまま
export function widenForCaption(
  catalog: CoreCatalog,
  page: ItemPage,
  before: PlacedShape,
  next: PlacedShape,
): PlacedShape {
  const def = shapeDefOf(catalog, next.item)
  const prop = def !== NO_SHAPE_DEF ? def.captionProp : undefined
  if (prop === undefined) return next
  const caption = (p: PlacedShape) => (p.props as Record<string, unknown>)[prop]
  if (caption(next) === caption(before)) return next
  const size = placedSize(catalog, next)
  const paper = roomOf(catalog, page)
  if (size === NO_SIZE) return next
  const from = catalog.pageTypes.get(page.type)?.growFrom?.(settingsAt(catalog, page))
  // 1 つの向きに、want まで広げた位置と長さ（at は左か上、len は今の長さ、room は紙の長さ）
  const grow = (at: number, len: number, want: number, room: number, center: boolean) => {
    const to = Math.min(want, center ? room : room - at)
    if (to <= len) return { at, len }
    return { at: center ? Math.min(Math.max(0, Math.round(at - (to - len) / 2)), room - to) : at, len: to }
  }
  const x = grow(next.x, size.w, captionWidth(catalog, next), paper.w, from?.x === "center")
  const tall = captionHeight(catalog, next)
  const y = tall === null ? { at: next.y, len: size.h } : grow(next.y, size.h, tall, paper.h, from?.y === "center")
  if (x.len === size.w && y.len === size.h) return next
  return { ...next, x: x.at, y: y.at, w: x.len, h: y.len }
}

// 編集で縮めてよい下限（紙に収める）: 横がキャプションが全部見える幅、縦が一番低い高さ（箱はキャプション 1 行、リストは見出しと「＋」の行。
// 文字を縦に置く形はキャプションが全部見える高さ）。子を持つ形は、子がみな入る大きさより小さくしない（placed.ts の childrenSize）。
// 今それより小さければ今の大きさ。大きさを項目に写す形は、今の大きさ（縮めない）
export function floorsOf(catalog: CoreCatalog, page: ItemPage): Floors {
  const floors = new Map<string, Size>()
  for (const i of shapesOf(page)) {
    const size = placedSize(catalog, i)
    if (size === NO_SIZE) continue
    // 大きさを項目に写す形（定義の resizedTo）は、押されても縮まない（w・h を書いても、大きさは項目から決まるため）
    const def = shapeDefOf(catalog, i.item)
    if (def !== NO_SHAPE_DEF && def.resizedTo) {
      floors.set(i.id, size)
      continue
    }
    const children = childrenSize(catalog, i) ?? { w: 0, h: 0 }
    floors.set(i.id, {
      w: Math.min(size.w, Math.max(children.w, captionWidth(catalog, i))),
      h: Math.min(size.h, Math.max(children.h, captionHeight(catalog, i) ?? settledMin(minSize(catalog, i), size).h)),
    })
  }
  return floors
}

// 項目を変えたあとの形 shape の整え（before は変える前の形）: 定義の settle を書いた形はそれに通す。書いていない形は、データに持つ w・h を
// sizeOf の大きさに写す（大きさが項目から決まる形が、変えた項目に合う大きさになる。キャプションで行が増えたシェイプの高さなど）。形でないアイテムはそのまま。
// 前もあともピクトを持つ形は、ピクトの左右の所を保つ（寄せや字の幅が変わっても、ピクトとつないだ線は動かず、枠がずれる）。
// before が無ければ、置く前の形の整え（前の形に合わせる所は無い）
export function settledShape(catalog: CoreCatalog, shape: PlacedShape, before?: PlacedShape): PlacedShape {
  const def = shapeDefOf(catalog, shape.item)
  if (def === NO_SHAPE_DEF) return shape
  const next = def.settle
    ? (def.settle(shape as ShapeData, before as ShapeData | undefined) as PlacedShape)
    : sizeCopied(def, shape)
  if (!before) return next
  const was = shapeFigureOf(catalog, before)
  const now = shapeFigureOf(catalog, next)
  if (was === NO_FIGURE || now === NO_FIGURE || was.rect.x === now.rect.x) return next
  return { ...next, x: next.x + was.rect.x - now.rect.x }
}

// データに持つ w・h を sizeOf の大きさに写した形（settle を書いていない形の整え）
function sizeCopied(def: ShapeItemDef, shape: PlacedShape): PlacedShape {
  if (!def.sizeOf || (shape.w === undefined && shape.h === undefined)) return shape
  const size = def.sizeOf(shape as ShapeData)
  return {
    ...shape,
    ...(shape.w !== undefined && { w: size.w }),
    ...(shape.h !== undefined && { h: size.h }),
  }
}

// ピクトを持つ形（定義の figureOf と resizedFigure）のピクトの大きさを figure にした形。つかんだ角 grabbed の反対の辺を保つ:
// 上下は、上の角ならピクトの下の辺、ほかは上。左右は、寄せが真ん中ならピクトの真ん中、左寄せ・右寄せなら、つかんだ角の反対の辺（角が無ければ寄せた側の辺）。
// scale は中身ごと拡大して描く形の拡大率（位置のずれにかける。スライド）。ピクトの大きさを変えられない形は CANNOT_RESIZE
export function figureResized(
  catalog: CoreCatalog,
  item: PlacedShape,
  figure: Size,
  grabbed: Edges = {},
  scale = 1,
): PlacedShape | typeof CANNOT_RESIZE {
  const def = shapeDefOf(catalog, item.item)
  const size = placedSize(catalog, item)
  const was = shapeFigureOf(catalog, item)
  if (def === NO_SHAPE_DEF || !def.resizedFigure || size === NO_SIZE || was === NO_FIGURE) return CANNOT_RESIZE
  const next = def.resizedFigure(item as ShapeData, figure) as PlacedShape
  const now = shapeFigureOf(catalog, next)
  const after = placedSize(catalog, next)
  if (after === NO_SIZE || now === NO_FIGURE) return CANNOT_RESIZE
  // 保つ点の、ピクトの左の辺からの割合（0 は左の辺、1 は右の辺）
  const keep = keptSideOf(was.align, grabbed)
  const keptX = (r: Rect) => r.x + r.w * keep
  return {
    ...next,
    x: item.x + (keptX(was.rect) - keptX(now.rect)) * scale,
    y: grabbed.y === "top" ? item.y + (was.rect.y + was.rect.h - (now.rect.y + now.rect.h)) * scale : item.y,
  }
}

// ピクトの大きさを変えるとき左右で保つ点の、ピクトの左の辺からの割合（figureResized）
function keptSideOf(align: Align, grabbed: Edges): number {
  if (align === "center") return 0.5
  const side = grabbed.x === "left" ? "right" : grabbed.x === "right" ? "left" : align
  return side === "left" ? 0 : 1
}

// ピクトを持つ形の、ピクトの角 corner をつかんで紙の上で by だけ動かしたときのピクトの大きさ（寄せが真ん中ならピクトは真ん中を保つので、幅は両側へ 2 倍変わる）。
// ratio なら、幅と高さの比を保つ（resizedBy と同じく、大きく変わった方の割合に合わせる。どちらも一番小さいピクトを割らない所で止める）。
// ピクトの大きさを変えられない形・角でなければ CANNOT_RESIZE
export function figureStretchedBy(
  catalog: CoreCatalog,
  item: PlacedShape,
  corner: Edges,
  by: Point,
  ratio = false,
): Size | typeof CANNOT_RESIZE {
  const figure = shapeFigureOf(catalog, item)
  if (!figureResizable(catalog, item) || figure === NO_FIGURE || !corner.x || !corner.y) return CANNOT_RESIZE
  const fig = figure.rect
  const pulled = {
    w: fig.w + (figure.align === "center" ? 2 : 1) * (corner.x === "right" ? by.x : -by.x),
    h: fig.h + (corner.y === "bottom" ? by.y : -by.y),
  }
  if (!ratio) return pulled
  const least = leastFigure(catalog, item)
  const grown = furtherOf(pulled.w / fig.w, pulled.h / fig.h)
  const f = Math.max(grown, least.w / fig.w, least.h / fig.h)
  return { w: fig.w * f, h: fig.h * f }
}

// 一番小さいピクトの大きさ（定義の resizedFigure が止める大きさ）
function leastFigure(catalog: CoreCatalog, item: PlacedShape): Size {
  const def = shapeDefOf(catalog, item.item)
  if (def === NO_SHAPE_DEF || !def.resizedFigure) return { w: 0, h: 0 }
  const least = shapeFigureOf(catalog, def.resizedFigure(item as ShapeData, { w: 0, h: 0 }) as PlacedShape)
  return least === NO_FIGURE ? { w: 0, h: 0 } : least.rect
}
