// AI に見せる、形の描いた位置と大きさ（read_page に添える placed）: ページのタイプのプレゼンテーションの aiPlaced が決める（無ければ添えない）。
// データの位置（子は親の左上から）や w・h（書いていない形、子で大きく描く形がある）と違い、紙の上の左上と、描いた幅・高さ。
// 置いたアイテムで描くプレゼンテーション（紙など）は itemAiPlaced を使う: どの深さの形も、置いた順に

import { pagesOf } from "../../../core/book"
import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import { type ItemPage, slideOf, walkShapes } from "../../../core/placed"
import type { Book } from "../../../core/schema/book"
import { NO_FIGURE, NO_SIZE, placedSize, shapeFigureOf } from "./placed"
import { slideFigureOf, slideScaleOf } from "./slide-scale"

// 形 1 つの、紙の上の左上と描いた大きさ。絵と字を分けて持つ形は、絵の四角（紙の上）も
export interface AiPlaced {
  id: string
  x: number
  y: number
  w: number
  h: number
  figure?: { x: number; y: number; w: number; h: number }
}

// AI に見せるために読む、定義オブジェクトのメソッド（定義オブジェクトの拡張ポイントに書き足す）
declare module "../../../core/catalog" {
  interface PresentationExtras {
    // ページ page の形の、描いた位置と大きさ（無ければ添えない）
    aiPlaced?(catalog: CoreCatalog, page: ItemPage): readonly AiPlaced[]
  }
}

// 置いたアイテムの、描いた位置と大きさ（どの深さの形も。大きさの分からない形は入れない）
export function itemAiPlaced(catalog: CoreCatalog, page: ItemPage): AiPlaced[] {
  return walkShapes(page).flatMap(({ shape, at }) => {
    const size = placedSize(catalog, shape)
    if (size === NO_SIZE) return []
    const figure = shapeFigureOf(catalog, shape)
    const f =
      figure !== NO_FIGURE ? { figure: { ...figure.rect, x: at.x + figure.rect.x, y: at.y + figure.rect.y } } : {}
    return [{ id: shape.id, ...at, ...size, ...f }]
  })
}

// ページの slide の形の、描いた位置と大きさ（重ねの順に。大きさは slideScaleOf の外の大きさ。大きさの分からない形は入れない）
export const slideAiPlaced = (catalog: CoreCatalog, page: ItemPage): AiPlaced[] =>
  slideOf(page).flatMap(s => {
    const sized = slideScaleOf(catalog, s)
    if (sized === NO_SIZE) return []
    const figure = slideFigureOf(catalog, s)
    const f = figure !== NO_FIGURE ? { figure: { ...figure, x: s.x + figure.x, y: s.y + figure.y } } : {}
    return [{ id: s.id, x: s.x, y: s.y, ...sized.outer, ...f }]
  })

// 描いた位置と大きさを答えない（ページのタイプのプレゼンテーションが aiPlaced を持たない）
export const NO_AI_PLACED = "none"

// ページ page の形の、描いた位置と大きさ（ページのタイプのプレゼンテーションが aiPlaced を持たなければ NO_AI_PLACED）
export function aiPlacedOfPage(catalog: CoreCatalog, page: ItemPage): readonly AiPlaced[] | typeof NO_AI_PLACED {
  const aiPlaced = catalog.presentations.get(pageType(catalog, page.type).presentation)?.aiPlaced
  return aiPlaced ? aiPlaced(catalog, page) : NO_AI_PLACED
}

// ブック book のページごとの、描いた位置と大きさ（ページの id ごと。aiPlacedOfPage）
export function aiPlacedOf(
  catalog: CoreCatalog,
  book: Book,
): Record<string, readonly AiPlaced[] | typeof NO_AI_PLACED> {
  return Object.fromEntries(pagesOf(book).map(p => [p.id, aiPlacedOfPage(catalog, p)]))
}
