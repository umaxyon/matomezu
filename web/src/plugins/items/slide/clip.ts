// slide の写し: 選んだ描画シェイプから写しを作り（slideClipOf）、OS のクリップボードから読んだ物を確かめ（slideClipOfData）、貼る位置を決める（clipAt・clipShiftedOff）。
// 写しは、ページの slide の形と同じデータ（read_book が返す物。関数を含まない）を、slide の重ね順に並べた物。貼っても前後が保たれる

import {
  type CoreCatalog,
  type ItemPage,
  type PlacedShape,
  type Point,
  type ShapeData,
  slideOf,
} from "../../../plugin-api"
import { fitsItem, placeableOn } from "./actions"

export interface SlideClip {
  shapes: PlacedShape[] // 写した形（slide の重ね順。x・y は写したときの紙の上の左上）
}

// 選んだ物 selection のうち、ページ page の slide にある形の写し（slide の重ね順）。無ければ null
export function slideClipOf(page: ItemPage, selection: readonly string[]): SlideClip | null {
  const chosen = new Set(selection)
  const shapes = slideOf(page).filter(s => chosen.has(s.id))
  return shapes.length === 0 ? null : { shapes }
}

// OS のクリップボードから読んだ値 data を、写しとして確かめる（古い版の窓や外のページからも来るので、アイテムの定義の項目と最小の大きさまで見る）。合わなければ null
export function slideClipOfData(catalog: CoreCatalog, data: unknown): SlideClip | null {
  if (typeof data !== "object" || data === null || !("shapes" in data)) return null
  const { shapes } = data
  if (!Array.isArray(shapes) || shapes.length === 0) return null
  const ok = shapes.every(
    (s): s is ShapeData<Record<string, unknown>> =>
      typeof s === "object" && s !== null && "item" in s && typeof s.item === "string" && fitsItem(catalog, s),
  )
  return ok ? { shapes: shapes as PlacedShape[] } : null
}

// 写し clip の形が全部、ページ page のタイプの slide に置けるか
export const clipPlaceableOn = (catalog: CoreCatalog, page: ItemPage, clip: SlideClip): boolean =>
  clip.shapes.every(s => placeableOn(catalog, page, s.item))

// 写しの全体の左上（形の x・y の一番小さい所）
const originOf = (clip: SlideClip): Point => ({
  x: Math.min(...clip.shapes.map(s => s.x)),
  y: Math.min(...clip.shapes.map(s => s.y)),
})

// 写し clip を、全体の左上が at になるよう動かした写し（形どうしの並びは保つ）
export function clipAt(clip: SlideClip, at: Point): SlideClip {
  const from = originOf(clip)
  const dx = Math.round(at.x - from.x)
  const dy = Math.round(at.y - from.y)
  return { shapes: clip.shapes.map(s => ({ ...s, x: s.x + dx, y: s.y + dy })) }
}

// 元の位置に貼るときにずらす幅（複製と同じ）
export const PASTE_SHIFT = 16

// 写し clip を、ページ page の slide に同じアイテムが同じ位置にある形が無くなるまで、PASTE_SHIFT ずつ右下へずらした写し
export function clipShiftedOff(page: ItemPage, clip: SlideClip): SlideClip {
  const taken = new Set(slideOf(page).map(s => `${s.item}\n${s.x}\n${s.y}`))
  let now = clip
  while (now.shapes.some(s => taken.has(`${s.item}\n${s.x}\n${s.y}`))) {
    const at = originOf(now)
    now = clipAt(now, { x: at.x + PASTE_SHIFT, y: at.y + PASTE_SHIFT })
  }
  return now
}
