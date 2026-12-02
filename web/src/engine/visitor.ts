// 常駐がビジターの窓に渡す前に削る物（定義と機能台帳の「ビジターの窓に見せる」）: 見せるアノテーションの種類と、ビジターの窓に見せない書庫の id

import type { CoreCatalog } from "../core/core-catalog"

// 常駐が渡す、一番上のフォルダの行（バックヤード・ゴミ箱・読めない物のフォルダ）。ほかの役の行は見ない
interface TopRow {
  folderRole?: unknown
  id?: unknown
  backyard?: unknown
  lineup?: unknown
}

// 並びの要素の、元のエントリの id と、在ったフォルダから上への id の列（ゴミ箱は要素そのもの、読めない物のフォルダは entry が元のエントリ）
function movedOf(role: unknown, element: unknown): { id: string; from: readonly unknown[] } | undefined {
  if (typeof element !== "object" || element === null) return undefined
  const e = element as { id?: unknown; entry?: { id?: unknown }; from?: unknown }
  const id = role === "unreadable" ? e.entry?.id : e.id
  return typeof id === "string" && Array.isArray(e.from) ? { id, from: e.from } : undefined
}

// ビジターの窓に見せない書庫の id: 中を見せると名乗らないバックヤード（定義の無い物も）の行と、そこから
// ゴミ箱か読めない物のフォルダへ移った物（中の物は、常駐が上のフォルダから決める）
export function visitorHiddenOf(catalog: CoreCatalog, rows: readonly TopRow[]): string[] {
  const yards = rows.filter(
    r =>
      r.folderRole === "backyard" &&
      typeof r.id === "string" &&
      !(typeof r.backyard === "string" && catalog.backyards.get(r.backyard)?.shownToVisitors === true),
  )
  const hidden = new Set(yards.map(r => r.id as string))
  const moved = rows
    .filter(r => (r.folderRole === "trash" || r.folderRole === "unreadable") && Array.isArray(r.lineup))
    .flatMap(r => (r.lineup as unknown[]).map(e => movedOf(r.folderRole, e)))
    .filter(m => m !== undefined && m.from.some(at => typeof at === "string" && hidden.has(at)))
    .map(m => m!.id)
  return [...hidden, ...moved]
}

// 見せるアノテーションの種類の id
export const visitorNotesOf = (catalog: CoreCatalog): string[] =>
  [...catalog.annotations.values()].filter(a => a.shownToVisitors === true).map(a => a.id)
