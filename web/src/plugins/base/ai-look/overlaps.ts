// AI に見せる、重なった物（read_page に添える overlaps）: 形どうしの重なり・線が形を横切る所・線が形の縁を走る所・線が両端の形の文字の在る所を通る所・
// 線どうしが同じ所を走る所・線どうしが交わる所・文字の在る所（線のキャプションの札など）がほかの物にかぶる所。1 件ごとにその種類を添える。
// ページのタイプのプレゼンテーションの aiOverlaps が決める（無ければ添えない）。置いたアイテムで描くプレゼンテーション（紙など）は itemAiOverlaps を使う。
// 判定は並べ方の点数と同じ place/clashes.ts で、ここではかぶった所を小数 1 桁にする

import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { Rect } from "../../../core/geom"
import type { ItemPage } from "../../../core/placed"
import { type ClashKind, clashesOf } from "../place/clashes"

// AI に見せる重なり 1 つ: 種類 kind の、物の id とその中の所（検索単位の名前。物そのものなら無い）が、ほかの物 over とその中の所 overPart にかぶる。
// at はかぶった所を囲む四角（紙の座標。縁を走るなら走る形の四角）
export type AiOverlapKind = ClashKind
export interface AiOverlap {
  kind: AiOverlapKind
  id: string
  part?: string
  over: string
  overPart?: string
  at: Rect
}

declare module "../../../core/catalog" {
  interface PresentationExtras {
    // ページ page の、重なった物（無ければ添えない）
    aiOverlaps?(catalog: CoreCatalog, page: ItemPage): readonly AiOverlap[]
  }
}

// 重なった物を答えない（ページのタイプのプレゼンテーションが aiOverlaps を持たない）
export const NO_AI_OVERLAPS = "none"

// ページ page の、重なった物（ページのタイプのプレゼンテーションが aiOverlaps を持たなければ NO_AI_OVERLAPS）
export function aiOverlapsOfPage(catalog: CoreCatalog, page: ItemPage): readonly AiOverlap[] | typeof NO_AI_OVERLAPS {
  const aiOverlaps = catalog.presentations.get(pageType(catalog, page.type).presentation)?.aiOverlaps
  return aiOverlaps ? aiOverlaps(catalog, page) : NO_AI_OVERLAPS
}

// かぶった所は小数 1 桁で見せる
const round = (v: number) => Math.round(v * 10) / 10

// 置いたアイテムの、重なった物（place/clashes.ts の clashesOf の順に）
export function itemAiOverlaps(catalog: CoreCatalog, page: ItemPage): AiOverlap[] {
  return clashesOf(catalog, page).map(({ at, ...c }) => ({
    ...c,
    at: { x: round(at.x), y: round(at.y), w: round(at.w), h: round(at.h) },
  }))
}
