// 紙の上（items）とスライドの並び（slide）のどちらに置いた形も、id で探して書き戻す（リストの行のアクションのように、どちらに置いた形にも効くアクションが使う）。
// core の findShape・replaceShape は紙の上だけを探す
import { findShape, type ItemPage, NO_ITEM, type PlacedShape, replaceShape, slideOf } from "../../../core/placed"

// ページ page のスライドの並びを、紙の上の並びとして読むページ（core の walkShapes・findShape などでスライドの並びをたどるとき）
export const slideAsItems = (page: ItemPage): ItemPage => ({ ...page, items: slideOf(page) })

// ページ page の、id の形（紙の上を先に、どの深さの子の形も探す。無ければ NO_ITEM）
export function findShapeOnPage(page: ItemPage, id: string): PlacedShape | typeof NO_ITEM {
  const found = findShape(page, id)
  if (found !== NO_ITEM) return found.shape
  const onSlide = findShape(slideAsItems(page), id)
  return onSlide === NO_ITEM ? NO_ITEM : onSlide.shape
}

// id の形を f の返す形に置き換えたページ（形の在る方の並びを書き換える）。形が無ければ NO_ITEM
export function replaceShapeOnPage(
  page: ItemPage,
  id: string,
  f: (shape: PlacedShape) => PlacedShape,
): ItemPage | typeof NO_ITEM {
  const onItems = replaceShape(page, id, f)
  if (onItems !== NO_ITEM) return onItems
  const onSlide = replaceShape(slideAsItems(page), id, f)
  return onSlide === NO_ITEM ? NO_ITEM : { ...page, slide: (onSlide.items ?? []) as readonly PlacedShape[] }
}
