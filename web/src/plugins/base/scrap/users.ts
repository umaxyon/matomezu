// ページを使っている所（core/page-users.ts の PageUsers）のうち、スクラップの分: 消すページ targets のそれぞれを指すスクラップ（スクラップフレームの形）を持つ見える所のページ。
// 常駐が書庫の全部の行 pages・folders で引く（ホストのエンジンから呼ぶ）

import type { CoreCatalog } from "../../../core/core-catalog"
import type { Folders } from "../../../core/folders"
import type { PageUsers } from "../../../core/page-users"
import { type ItemPage, pagesDrawnOn } from "../../../core/placed"
import { inSight } from "../../../core/references"

export const scrapUsersOf = (
  catalog: CoreCatalog,
  pages: readonly unknown[],
  folders: readonly unknown[],
  targets: readonly string[],
): PageUsers =>
  pageUsersIn(catalog, pages, folders, targets, page =>
    // スクラップが指すページは、スクラップフレームの形の、描くのに中身を使うページ
    pagesDrawnOn(catalog, page, def => (def as { scrapFrame?: true }).scrapFrame === true),
  )

// 書庫の行の全部（ページの行 pages とフォルダの行 folders。常駐が持つ生の行）から、ページ targets のそれぞれを使っている見える所のページ（pointed が、そのページの中の物が指すページの id を答える）。
// 使っているページのうち、ゴミ箱・読めない物のフォルダの中の物は数えない（一緒に消えるか、開けない）。バックヤードの中の物は数える
function pageUsersIn(
  catalog: CoreCatalog,
  pages: readonly unknown[],
  folders: readonly unknown[],
  targets: readonly string[],
  pointed: (page: ItemPage) => readonly string[],
): PageUsers {
  const asked = new Set(targets)
  const table = Object.fromEntries(
    folders.flatMap(f => (isRow(f) && typeof f.id === "string" ? [[f.id, f]] : [])),
  ) as unknown as Folders
  const users: Record<string, string[]> = {}
  let sure = true
  for (const page of pages) {
    if (!isRow(page) || typeof page.id !== "string" || !inSight(table, page.id)) continue
    if (typeof page.type !== "string" || !catalog.pageTypes.has(page.type)) {
      sure = false
      continue
    }
    let to: readonly string[]
    try {
      to = pointed(page as unknown as ItemPage)
    } catch {
      sure = false
      continue
    }
    for (const target of new Set(to)) {
      if (!asked.has(target)) continue
      users[target] ??= []
      users[target].push(page.id)
    }
  }
  return { users, sure }
}

const isRow = (r: unknown): r is Record<string, unknown> => typeof r === "object" && r !== null
