// AI に見せる、文字が全部は出ない物（read_page に添える truncated）: … で切ったキャプションや本文と、高さに収まらず出さない本文。
// ページのタイプのプレゼンテーションの aiTruncated が決める（無ければ添えない）。置いたアイテムで描くプレゼンテーション（紙など）は itemAiTruncated を使う。
// 物の中の切れた所は、検索単位の名前（形の定義の search の piece。キャプションは項目の名前、箱はブロックの id など）で答える。
// 全部を出すように直すアクションと引数も添える（AI はそのまま perform に渡す）。アイテムはアクションを知らないので、形の定義の truncatedOf は切れた所と要る大きさだけを答え、
// 直す引数はアクションの定義の truncatedFix が作る（形の大きさを変える item-resize・リストの行の高さの row-lines-set など）。
// 置いたアイテムで描かないプレゼンテーション（木など）は、自分のアクションを自分で添える

import { type CatalogCheckDef, type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { ActionDef } from "../../../core/def/action"
import type { ShapeData } from "../../../core/def/item"
import type { Size } from "../../../core/geom"
import { inspect } from "../../../core/inspect"
import { splitId } from "../../../core/names"
import { type ItemPage, slideOf, walkShapes } from "../../../core/placed"
import { warning } from "../../../core/warnings"
import { NO_SHAPE_DEF, NO_SIZE, placedSize, shapeDefOf } from "../place/placed"
import { slideScaleOf } from "../place/slide-scale"

// 直すアクション 1 つ: アクションの id と引数（perform に渡す形。対象のページは、その物のページ）
export interface AiFix {
  action: string
  args: Readonly<Record<string, unknown>>
}

// 形 1 つの、文字が全部は出ない所と、全部を出すのに要る外の大きさ（今より大きい値だけ）
export interface Truncated {
  parts: readonly string[] // 切れた所（検索単位の名前。上から）
  w?: number // 要る外の幅（キャプションや 1 行のブロックを … で切らずに出す）
  h?: number // 要る外の高さ（今の幅で、本文を全部出す。横向きの形のキャプションも）
}

// 切れた所が無い
export const NOT_TRUNCATED: Truncated = { parts: [] }

// このアクションでは直せない（アクションの truncatedFix の答え）
export const NO_TRUNCATED_FIX = "none"

// AI に見せる、文字が全部は出ない物 1 つ: 物の id と、その中の切れた所と、全部を出すように直すアクション（直せなければ添えない）
export interface AiTruncated {
  id: string
  parts: readonly string[] // 切れた所（検索単位の名前。上から）
  fixes?: readonly AiFix[] // 上から順に行えば、全部が出る
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 大きさ size で描いた形 item の中の、文字が全部は出ない所と要る大きさ（ビューと同じ計算で）
    truncatedOf?(item: D, size: Size): Truncated
  }
  interface ActionExtras {
    // 置いた形 item の切れ truncated（形の定義の truncatedOf の答え）を直すときの、このアクションの引数（直せなければ NO_TRUNCATED_FIX）。
    // ページが対象のアクションに書く（ほかに書けば聞かない。TRUNCATED_FIX_CHECK）。付く先 attach に items を書いたアクションには、その種類の形だけを聞く
    truncatedFix?(
      catalog: CoreCatalog,
      item: ShapeData,
      truncated: Truncated,
    ): Readonly<Record<string, unknown>> | typeof NO_TRUNCATED_FIX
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

// ページ page のタイプで AI が使える、切れを直すアクション（利用者だけが行う userOnly は除く）。形の外の大きさを先に変え、そのあと中を直すように、付く先 attach に items を書かない物を先に並べる。
// onSlide なら slide の形を直すアクション（付く先 attach に slides を書いた物）だけ、そうでなければそれ以外
function truncatedFixers(catalog: CoreCatalog, page: ItemPage, onSlide: boolean): ActionDef[] {
  const usable = [...catalog.actions.values()].filter(
    a =>
      a.truncatedFix &&
      a.target === "page" &&
      !a.userOnly &&
      (a.attach?.slides === true) === onSlide &&
      inspect(catalog, { kind: "type", action: a.id, type: page.type }).value === true,
  )
  return [...usable.filter(a => !a.attach?.items), ...usable.filter(a => a.attach?.items)]
}

// 置いたアイテムの、文字が全部は出ない物（どの深さの形も、置いた順に。描く大きさは placedSize）と、直すアクション
export function itemAiTruncated(catalog: CoreCatalog, page: ItemPage): AiTruncated[] {
  const found = walkShapes(page).flatMap(({ shape }) => {
    const def = shapeDefOf(catalog, shape.item)
    const size = placedSize(catalog, shape)
    if (def === NO_SHAPE_DEF || !def.truncatedOf || size === NO_SIZE) return []
    const truncated = def.truncatedOf(shape, size)
    return truncated.parts.length > 0 ? [{ shape, truncated }] : []
  })
  return withFixes(catalog, page, found, false)
}

// ページの slide の形の、文字が全部は出ない物（重ねの順に。描く大きさと、要る大きさにかける拡大率は slideScaleOf）と、直すアクション
export function slideAiTruncated(catalog: CoreCatalog, page: ItemPage): AiTruncated[] {
  const found = slideOf(page).flatMap(shape => {
    const def = shapeDefOf(catalog, shape.item)
    const sized = slideScaleOf(catalog, shape)
    if (def === NO_SHAPE_DEF || !def.truncatedOf || sized === NO_SIZE) return []
    const t = def.truncatedOf(shape, sized.drawn)
    const up = (n: number) => Math.ceil(n * sized.scale)
    const truncated: Truncated = {
      parts: t.parts,
      ...(t.w === undefined ? {} : { w: up(t.w) }),
      ...(t.h === undefined ? {} : { h: up(t.h) }),
    }
    return truncated.parts.length > 0 ? [{ shape: shape as ShapeData, truncated }] : []
  })
  return withFixes(catalog, page, found, true)
}

// 切れた形 found に、直すアクションを添える（onSlide なら slide の形を直すアクション）
function withFixes(
  catalog: CoreCatalog,
  page: ItemPage,
  found: readonly { shape: ShapeData; truncated: Truncated }[],
  onSlide: boolean,
): AiTruncated[] {
  if (found.length === 0) return []
  const fixers = truncatedFixers(catalog, page, onSlide)
  return found.map(({ shape, truncated }) => {
    const fixes = fixers.flatMap(a => {
      if (a.attach?.items && !(a.attach.items as readonly string[]).includes(shape.item)) return []
      const args = a.truncatedFix?.(catalog, shape, truncated) ?? NO_TRUNCATED_FIX
      return args === NO_TRUNCATED_FIX ? [] : [{ action: a.id, args }]
    })
    return { id: shape.id, parts: truncated.parts, ...(fixes.length > 0 ? { fixes } : {}) }
  })
}

// ページが対象でないアクションの truncatedFix は聞かないので、warning（W039）にする（台帳アセンブルのときの確かめ）
export const TRUNCATED_FIX_CHECK: CatalogCheckDef = catalog =>
  [...catalog.actions.values()]
    .filter(a => a.truncatedFix && a.target !== "page")
    .map(a => warning("W039", splitId(a.id).owner ?? "", { id: a.id }))
