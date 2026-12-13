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
  let sure = true
  const add = (got: AssetsInUse) => {
    for (const id of got.ids) ids.add(id)
    sure &&= got.sure
  }
  for (const page of pages) add(pageAssets(catalog, page))
  for (const [id, value] of Object.entries(settings)) add(settingAssets(catalog, id, value))
  for (const [subject, table] of Object.entries(records)) {
    for (const record of Object.values(table)) add(recordAssets(catalog, subject, record))
  }
  for (const list of annotations) add(annotationAssets(catalog, list))
  return { ids: [...ids].sort(), sure }
}

const NONE: AssetsInUse = { ids: [], sure: true }
const UNSURE: AssetsInUse = { ids: [], sure: false }

// 定義の assetsOf の答え（投げたら答えられない）
function answered(f: () => Iterable<string>): AssetsInUse {
  try {
    return { ids: [...f()], sure: true }
  } catch {
    return UNSURE
  }
}

// ページの行 page が指すアセット（ページのタイプが答える。タイプが機能台帳に無い・形が読めないなら答えられない）
export function pageAssets(catalog: CoreCatalog, page: unknown): AssetsInUse {
  const type = typeof page === "object" && page !== null && "type" in page ? page.type : undefined
  const def = typeof type === "string" ? catalog.pageTypes.get(type) : undefined
  if (!def) return UNSURE
  const of = def.assetsOf
  return of ? answered(() => of(page as Page)) : NONE
}

// 利用者の設定の項目 id の値 value が指すアセット（項目が答える。機能台帳に無い項目は数えない）
export function settingAssets(catalog: CoreCatalog, id: string, value: unknown): AssetsInUse {
  const of = catalog.userSettings.get(id)?.assetsOf
  return of ? answered(() => of(value as never)) : NONE
}

// 種類 subject のレコード record が指すアセット（種類が答える。種類が機能台帳に無ければ答えられない）
export function recordAssets(catalog: CoreCatalog, subject: string, record: unknown): AssetsInUse {
  const def = catalog.subjects.get(subject)
  if (!def) return UNSURE
  const of = def.assetsOf
  return of ? answered(() => of(record as never, catalog)) : NONE
}

// アノテーションの並び list が指すアセット（種類が答える。並びでない・種類が機能台帳に無いなら答えられない）
export function annotationAssets(catalog: CoreCatalog, list: unknown): AssetsInUse {
  if (!Array.isArray(list)) return UNSURE
  const ids: string[] = []
  let sure = true
  for (const a of list as unknown[]) {
    const kind = (a as { annotation?: unknown } | null)?.annotation
    const def = typeof kind === "string" ? catalog.annotations.get(kind) : undefined
    const of = def?.assetsOf
    const got = !def ? UNSURE : of ? answered(() => of((a as { props?: unknown }).props as never)) : NONE
    ids.push(...got.ids)
    sure &&= got.sure
  }
  return { ids, sure }
}

// ページの行の並び pages のうち、アセット asset を指すページの id（並びの順。答えられないページは入れない）
export function pagesUsingAsset(catalog: CoreCatalog, pages: readonly unknown[], asset: string): string[] {
  return pages.filter(page => pageAssets(catalog, page).ids.includes(asset)).map(page => (page as Page).id)
}
