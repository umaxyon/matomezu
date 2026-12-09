// slide に置いた、中身ごと拡大して描く形（ページのタイプの slide.scaled の形）の拡大率と大きさ。
// データの w・h は拡大した外の大きさで、中身は外の大きさを拡大率で割った大きさに描いてから拡大する。slide の形を描く・測る所は、ここで読む

import type { CoreCatalog } from "../../../core/core-catalog"
import type { Size } from "../../../core/geom"
import type { PlacedShape } from "../../../core/placed"
import { NO_SHAPE_DEF, NO_SIZE, placedSize, shapeDefOf, stretchOf } from "./placed"

const round = (n: number, by = 100): number => Math.round(n * by) / by

// slide の形の拡大率と大きさ
export interface SlideScale {
  scale: number // 拡大率（持たない形は 1）
  drawn: Size // 中身を描く大きさ（データの w・h を拡大率で割り、placedSize で決めた大きさ）
  outer: Size // 紙の上の大きさ（drawn に拡大率をかけた大きさ。データの w・h と同じく 0.01 px で丸める）
}

// slide の形 shape の拡大率と大きさ（大きさの無い形は NO_SIZE）
export function slideScaleOf(catalog: CoreCatalog, shape: PlacedShape): SlideScale | typeof NO_SIZE {
  const scale = shape.scale ?? 1
  const inner = {
    ...shape,
    ...(shape.w === undefined ? {} : { w: shape.w / scale }),
    ...(shape.h === undefined ? {} : { h: shape.h / scale }),
  } as PlacedShape
  const drawn = placedSize(catalog, inner)
  if (drawn === NO_SIZE) return NO_SIZE
  if (scale === 1) return { scale, drawn, outer: drawn }
  return { scale, drawn, outer: { w: round(drawn.w * scale), h: round(drawn.h * scale) } }
}

// 拡大率を持つ形 shape の、紙の上の大きさを outer にした形。withContent なら中身ごと拡大し（拡大率を幅の倍率で変え、描く大きさはそのまま）、
// そうでなければ枠を変える（拡大率はそのまま）。幅だけを変える形（base の stretch が width）は w だけを書く（高さは中身から決まる）
export function slideResized(catalog: CoreCatalog, shape: PlacedShape, outer: Size, withContent: boolean): PlacedShape {
  const now = slideScaleOf(catalog, shape)
  if (now === NO_SIZE) return shape
  const factor = now.outer.w > 0 ? outer.w / now.outer.w : now.outer.h > 0 ? outer.h / now.outer.h : 1
  const scale = withContent ? round(now.scale * factor, 10000) : now.scale
  const size = withContent ? { w: now.drawn.w * scale, h: now.drawn.h * scale } : outer
  const widthOnly = stretchOf(catalog, shape.item) === "width"
  // フィールドの並びは変えず、元の位置で書き換える（幅だけを変える形は h を書かない）
  const next: Record<string, unknown> = { ...shape, w: round(size.w), h: round(size.h), scale }
  if (widthOnly) delete next.h
  return next as unknown as PlacedShape
}

// 拡大率 scale で描く形 item を、slide に置くときの紙の上の大きさ（アイテムの大きさ〈定義の size〉に拡大率をかける。形でなければ NO_SIZE）
export function slidePlaceSize(catalog: CoreCatalog, item: string, scale: number): Size | typeof NO_SIZE {
  const def = shapeDefOf(catalog, item)
  if (def === NO_SHAPE_DEF) return NO_SIZE
  return { w: round(def.size.w * scale), h: round(def.size.h * scale) }
}

// 拡大率 scale で描く形 item の、紙の上の一番小さい幅と高さ（アイテムの一番小さい大きさ〈定義の min〉に拡大率をかける。定義に無ければ NO_SIZE）
export function slideMinOf(catalog: CoreCatalog, item: string, scale: number): Size | typeof NO_SIZE {
  const def = shapeDefOf(catalog, item)
  if (def === NO_SHAPE_DEF || !def.min) return NO_SIZE
  return { w: def.min.w * scale, h: def.min.h * scale }
}

// slide の形 shape の紙の上の大きさが、一番小さい幅と高さ（slideMinOf）より小さいか（描く大きさがアイテムの一番小さい大きさより小さい）
export function slideTooSmall(catalog: CoreCatalog, shape: PlacedShape): boolean {
  const min = slideMinOf(catalog, shape.item, shape.scale ?? 1)
  const now = slideScaleOf(catalog, shape)
  if (min === NO_SIZE || now === NO_SIZE) return false
  // 外の大きさを丸めた分は許す
  return now.outer.w + 0.01 < min.w || now.outer.h + 0.01 < min.h
}
