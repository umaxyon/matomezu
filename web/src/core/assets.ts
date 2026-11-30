// アセット（画像のバイト列。常駐がブックのデータとは別に、中身の sha256 を id にして持つ）を指す物を数える。
// 指してよいのはページ（タイプの assetsOf が答える）と利用者の設定の値（項目の assetsOf が答える。利用者の設定の値だけが指すアセットがシステムアセット）。
// 常駐は、どのページ（ゴミ箱・読めない物のフォルダ・バックヤードの中も）からもどの利用者の設定の値からも指されないアセットを消す。
// 1 枚でも答えられないページ（タイプが機能台帳に無い・形が読めない・assetsOf が投げた）か値があれば、数えきれていないとして sure を false にする（常駐は消さない）。
// 機能台帳に無い利用者の設定の項目の値は数えない（アセットを指せるのはビルトインプラグインの項目だけで、ビルトインプラグインはいつも在る）

import { z } from "zod"
import type { CoreCatalog } from "./core-catalog"
import type { Page } from "./schema/book"
import type { Settings } from "./settings"

// アセットの id の形（中身の sha256 の 16 進。常駐の internal/server/assets.go の assetIDPattern と同じ）
export const ASSET_ID = z.string().regex(/^[0-9a-f]{64}$/)

// アセットの置き場が受ける画像の種類（ファイルを選ぶ窓と落とした物を見分けるのに使う。中身で見分けるのはホスト。internal/server/assets.go）
export const ASSET_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"] as const

// アセットの中身を読む URL が無いとき（ホストの無い窓。画像は「画像がありません」と描く）
export const NO_ASSET_URL = ""

// 画面がホストに画像のバイト列を渡した答え: 置けたら、そのアセットの id と種類・幅・高さ（px）。置けなければ訳
// （too-large は上限 25MB を超えた、not-image は受ける種類の画像として読めない。常駐の internal/server/assets.go）
export type AssetPut =
  | { ok: true; asset: string; mime: string; width: number; height: number }
  | { ok: false; reason: "too-large" | "not-image" }

export interface AssetsInUse {
  ids: readonly string[]
  sure: boolean
}

// ページの行の並び pages と利用者の設定 settings が指すアセットの id（重ねない）
export function assetsInUse(catalog: CoreCatalog, pages: readonly unknown[], settings: Settings): AssetsInUse {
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
  return { ids: [...ids].sort(), sure: pagesSure && settingsSure }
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
