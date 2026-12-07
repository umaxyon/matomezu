// AI に見せる、文字が全部は出ない物（read_page に添える truncated）: … で切ったキャプションや本文と、高さに収まらず出さない本文。
// ページのタイプのプレゼンテーションの aiTruncated が決める（無ければ添えない）。置いたアイテムで描くプレゼンテーション（紙など）は itemAiTruncated を使う。
// 物の中の切れた所は、検索単位の名前（形の定義の search の piece。キャプションは項目の名前、箱はブロックの id など）で答える。
// 全部を出すのに要る大きさも添える（直す操作にそのまま渡す値: 形の外の幅 w・高さ h と、リストの行の本文の行数 lines）

import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import type { Size } from "../../../core/geom"
import { type ItemPage, walkShapes } from "../../../core/placed"
import { NO_SHAPE_DEF, NO_SIZE, placedSize, shapeDefOf } from "../place/placed"

// 形 1 つの、文字が全部は出ない所と、全部を出すのに要る大きさ（大きさを変えて出せる物だけ。今より大きい値だけ）
export interface Truncated {
  parts: readonly string[] // 切れた所（検索単位の名前。上から）
  w?: number // 要る外の幅（キャプションや 1 行のブロックを … で切らずに出す）
  h?: number // 要る外の高さ（今の幅で、本文を全部出す。横向きの形のキャプションも）
  lines?: Readonly<Record<string, number>> // リストの行（本文の検索単位の名前）ごとの、要る本文の行数
}

// 切れた所が無い
export const NOT_TRUNCATED: Truncated = { parts: [] }

// 文字が全部は出ない物 1 つ: 物の id と、その中の切れた所と要る大きさ
export interface AiTruncated extends Truncated {
  id: string
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 大きさ size で描いた形 item の中の、文字が全部は出ない所と要る大きさ（ビューと同じ計算で）
    truncatedOf?(item: D, size: Size): Truncated
  }
  interface PresentationExtras {
    // ページ page の、文字が全部は出ない物（無ければ添えない）
    aiTruncated?(catalog: CoreCatalog, page: ItemPage): readonly AiTruncated[]
  }
}

// 文字が全部は出ない物を答えない（ページのタイプのプレゼンテーションが aiTruncated を持たない）
export const NO_AI_TRUNCATED = "none"

// ページ page の、文字が全部は出ない物（ページのタイプのプレゼンテーションが aiTruncated を持たなければ NO_AI_TRUNCATED）
export function aiTruncatedOfPage(
  catalog: CoreCatalog,
  page: ItemPage,
): readonly AiTruncated[] | typeof NO_AI_TRUNCATED {
  const aiTruncated = catalog.presentations.get(pageType(catalog, page.type).presentation)?.aiTruncated
  return aiTruncated ? aiTruncated(catalog, page) : NO_AI_TRUNCATED
}

// 置いたアイテムの、文字が全部は出ない物（どの深さの形も、置いた順に。描く大きさは placedSize）
export function itemAiTruncated(catalog: CoreCatalog, page: ItemPage): AiTruncated[] {
  return walkShapes(page).flatMap(({ shape }) => {
    const def = shapeDefOf(catalog, shape.item)
    const size = placedSize(catalog, shape)
    if (def === NO_SHAPE_DEF || !def.truncatedOf || size === NO_SIZE) return []
    const truncated = def.truncatedOf(shape, size)
    return truncated.parts.length > 0 ? [{ id: shape.id, ...truncated }] : []
  })
}
