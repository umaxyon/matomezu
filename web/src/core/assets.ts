// アセット（画像のバイト列。常駐がブックのデータとは別に、中身の sha256 を id にして持つ）を指す物を数える。
// 指してよいのはページ（タイプの assetsOf が答える）と利用者の設定の値（項目の assetsOf が答える）とレコード（種類の assetsOf が答える）と
// アノテーション（種類の assetsOf が答える）。
// ページから指されず、利用者の設定の値かレコードかアノテーションだけが指すアセットがシステムアセット。
// 常駐は、どのページ（ゴミ箱・読めない物のフォルダ・バックヤードの中も）からも、どの利用者の設定の値・レコード・アノテーションからも指されないアセットを消す。
// 1 枚でも答えられないページ（タイプが機能台帳に無い・形が読めない・assetsOf が投げた）かレコード・アノテーション（種類が機能台帳に無い・assetsOf が投げた）か値があれば、
// 数えきれていないとして sure を false にする（常駐は消さない。外した追加プラグインの種類のレコードが指す画像を、戻す前に消さないため）。
// 機能台帳に無い利用者の設定の項目の値は数えない（値でアセットを指せるのはビルトインプラグインの項目だけで、ビルトインプラグインはいつも在る）

import type { CoreCatalog } from "./core-catalog"
import type { Records } from "./records"
import type { Page } from "./schema/book"
import type { Settings } from "./settings"

// アセットの id の形（中身の sha256 の 16 進）
export const ASSET_ID_PATTERN = /^[0-9a-f]{64}$/

// アセットの中身を読む URL が無いとき（ホストの無い窓。画像は「画像がありません」と描く）
export const NO_ASSET_URL = ""

// プラグインが配るファイルの URL が無いとき（ホストの無い窓か、配れないプラグイン）
export const NO_PLUGIN_FILE_URL = ""

// 画面がホストに画像のバイト列を渡した答え: 置けたら、そのアセットの id と種類・幅・高さ（px）。置けなければ訳
// （too-large は上限 25MB を超えた、not-image は受ける種類の画像として読めない。常駐の internal/server/assets.go）
export type AssetPut =
  | { ok: true; asset: string; mime: string; width: number; height: number }
  | { ok: false; reason: "too-large" | "not-image" }

export interface AssetsInUse {
  ids: readonly string[]
  sure: boolean
}

// ページの行の並び pages と利用者の設定 settings とレコード records（種類 → id → レコード）と、
// アノテーションの並びの並び annotations（ページかレコードごとの並び）が指すアセットの id（重ねない）
export function assetsInUse(
  catalog: CoreCatalog,
  pages: readonly unknown[],
  settings: Settings,
  records: Records,
  annotations: readonly unknown[],
): AssetsInUse {
  const ids = new Set<string>()
  const pagesSure = eachAssets(catalog, pages, (_, used) => {
    for (const id of used) ids.add(id)
  })
  let settingsSure = true
  for (const [id, value] of Object.entries(settings)) {
    const def = catalog.userSettings.get(id)
    if (!def?.assetsOf) continue
    try {
      for (const asset of def.assetsOf(value)) ids.add(asset)
    } catch {
      settingsSure = false
    }
  }
  let recordsSure = true
  for (const [subject, table] of Object.entries(records)) {
    const def = catalog.subjects.get(subject)
    if (!def) {
      if (Object.keys(table).length > 0) recordsSure = false
      continue
    }
    if (!def.assetsOf) continue
    for (const record of Object.values(table)) {
      try {
        for (const asset of def.assetsOf(record, catalog)) ids.add(asset)
      } catch {
        recordsSure = false
      }
    }
  }
  const annotationsSure = eachAnnotationAssets(catalog, annotations, id => ids.add(id))
  return { ids: [...ids].sort(), sure: pagesSure && settingsSure && recordsSure && annotationsSure }
}

// アノテーションの並びの並び lists が指すアセットの id を 1 つずつ f に渡す。答えられない物（並びでない・種類が機能台帳に無い・assetsOf が投げた）があれば false
function eachAnnotationAssets(catalog: CoreCatalog, lists: readonly unknown[], f: (id: string) => void): boolean {
  let sure = true
  for (const list of lists) {
    if (!Array.isArray(list)) {
      sure = false
      continue
    }
    for (const a of list as unknown[]) {
      const kind = (a as { annotation?: unknown } | null)?.annotation
      const def = typeof kind === "string" ? catalog.annotations.get(kind) : undefined
      if (!def) {
        sure = false
        continue
      }
      if (!def.assetsOf) continue
      try {
        for (const id of def.assetsOf((a as { props?: unknown }).props)) f(id)
      } catch {
        sure = false
      }
    }
  }
  return sure
}

// ページの行の並び pages のうち、アセット asset を指すページの id（並びの順。答えられないページは入れない）
export function pagesUsingAsset(catalog: CoreCatalog, pages: readonly unknown[], asset: string): string[] {
  const found: string[] = []
  eachAssets(catalog, pages, (page, used) => {
    if (used.includes(asset)) found.push(page.id)
  })
  return found
}

// ページの行の並び pages のそれぞれが指すアセットの id を f に渡す（ページのタイプが答える）。全部のページで答えられたか
function eachAssets(
  catalog: CoreCatalog,
  pages: readonly unknown[],
  f: (page: Page, ids: readonly string[]) => void,
): boolean {
  let sure = true
  for (const page of pages) {
    const type = typeof page === "object" && page !== null && "type" in page ? page.type : undefined
    const def = typeof type === "string" ? catalog.pageTypes.get(type) : undefined
    if (!def) {
      sure = false
      continue
    }
    if (!def.assetsOf) continue
    try {
      f(page as Page, [...def.assetsOf(page as Page)])
    } catch {
      sure = false
    }
  }
  return sure
}
