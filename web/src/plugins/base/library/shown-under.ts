// 中のブックをシステムフォルダの下に映すバックヤード: バックヤードの持ち主が、定義の拡張ポイント shownUnder（base が書き足す）で、自分のシステムフォルダの id を名乗る。
// 書庫の画面はそのシステムフォルダの直下に、AI の read_folder はそのシステムフォルダの中に、バックヤードの並びのブックを実の id のまま出す
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { problem } from "../../../core/errors"
import { splitId } from "../../../core/names"

declare module "../../../core/catalog" {
  interface BackyardExtras {
    // 中のブックを映すシステムフォルダの定義の id（同じプラグインの物）
    // 配布元を添える行の文言、取り外すときの注意と許可待ちから開く案内
    providerLabel?: import("../../../core/catalog").MessageKey
    uninstallNotice?: import("../../../core/catalog").MessageKey
    permissionGuide?: { ai: string; aiUi: string; value: string; label: import("../../../core/catalog").MessageKey }
    shownUnder?: string
  }
}

// システムフォルダの印から、その下に映すバックヤードの印へ（映す物が無ければ空）
export type ShownBackyards = ReadonlyMap<string, string>
export const NO_SHOWN_BACKYARDS: ShownBackyards = new Map()

const shownKept = new WeakMap<CoreCatalog["backyards"], ShownBackyards>()

// 機能台帳 catalog の、システムフォルダの印から映すバックヤードの印へ（台帳ごとに 1 回だけ作る）
export function shownBackyardsOf(catalog: Pick<CoreCatalog, "backyards">): ShownBackyards {
  const kept = shownKept.get(catalog.backyards)
  if (kept) return kept
  const made = new Map<string, string>()
  for (const b of catalog.backyards.values()) if (b.shownUnder !== undefined) made.set(b.shownUnder, b.id)
  const out = made.size === 0 ? NO_SHOWN_BACKYARDS : made
  shownKept.set(catalog.backyards, out)
  return out
}

// shownUnder が、同じプラグインの、物を置かせない（holdsNothing）システムフォルダを、ほかのバックヤードと重ならずに名指し、バックヤードがビジターに見せる物か
export const SHOWN_UNDER_CHECK: CatalogCheckDef = catalog => {
  const named = new Map<string, string>()
  return [...catalog.backyards.values()].flatMap(b => {
    const folder = b.shownUnder
    if (folder === undefined) return []
    if (!catalog.systemFolders.has(folder) || splitId(folder).owner !== splitId(b.id).owner)
      return [problem("E086", { id: b.id, folder })]
    const other = named.get(folder)
    if (other !== undefined) return [problem("E087", { id: b.id, folder, other })]
    named.set(folder, b.id)
    if (catalog.systemFolders.get(folder)?.holdsNothing !== true) return [problem("E089", { id: b.id, folder })]
    return b.shownToVisitors === true ? [] : [problem("E088", { id: b.id, folder })]
  })
}
