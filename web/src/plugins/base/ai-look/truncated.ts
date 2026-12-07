// AI に見せる、文字が全部は出ない物（read_page に添える truncated）: … で切ったキャプションや本文と、高さに収まらず出さない本文。
// ページのタイプのプレゼンテーションの aiTruncated が決める（無ければ添えない）。置いたアイテムで描くプレゼンテーション（紙など）は itemAiTruncated を使う。
// 物の中の切れた所は、検索単位の名前（形の定義の search の piece。キャプションは項目の名前、箱はブロックの id など）で答える。
// 全部を出すように直すアクションと引数も添える（形の大きさを変える item-resize・リストの行の高さ・木の節の大きさの選び方など。AI はそのまま perform に渡す）

import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import type { Size } from "../../../core/geom"
import { type ItemPage, walkShapes } from "../../../core/placed"
import { NO_SHAPE_DEF, NO_SIZE, placedSize, shapeDefOf } from "../place/placed"

// 直すアクション 1 つ: アクションの id と引数（perform に渡す形。対象のページは、その物のページ）
export interface AiFix {
  action: string
  args: Readonly<Record<string, unknown>>
}

// 物 1 つの、文字が全部は出ない所と、全部を出すように直すアクション（直せる物だけ。直せなければ添えない）
export interface Truncated {
  parts: readonly string[] // 切れた所（検索単位の名前。上から）
  fixes?: readonly AiFix[] // 上から順に行えば、全部が出る
}

// 形の大きさで測った、文字が全部は出ない所と、全部を出すのに要る外の大きさ（今より大きい値だけ）
export interface TruncatedSize {
  parts: readonly string[]
  w?: number // 要る外の幅（キャプションや 1 行のブロックを … で切らずに出す）
  h?: number // 要る外の高さ（今の幅で、本文を全部出す。横向きの形のキャプションも）
}

// 切れた所が無い
export const NOT_TRUNCATED: Truncated & TruncatedSize = { parts: [] }

// 形を大きくするアクション（紙の item-resize）
const ITEM_RESIZE = "@matomezu/paper:item-resize"

// 形 id の、大きさで測った切れ cut を、大きさを変えて直すアクションにした物（要る大きさが無ければ直すアクションを添えない）。more は後に続ける直すアクション
export function resizedTruncated(id: string, cut: TruncatedSize, more: readonly AiFix[] = []): Truncated {
  const need = { ...(cut.w !== undefined ? { w: cut.w } : {}), ...(cut.h !== undefined ? { h: cut.h } : {}) }
  const fixes = [
    ...(Object.keys(need).length > 0 ? [{ action: ITEM_RESIZE, args: { item: id, ...need } }] : []),
    ...more,
  ]
  return fixes.length > 0 ? { parts: cut.parts, fixes } : { parts: cut.parts }
}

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
