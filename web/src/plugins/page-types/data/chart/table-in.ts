// チャートが指すデータセットの表を引く: 読み口 used（drawsFrom の先だけ答える）から、id のページがデータセットなら、その表（列が 1 つ以上ある物だけ）
import type { UsedPages } from "../../../../plugin-api"
import { NO_PAGE } from "../../../../plugin-api"
import { DATASET, tableOf } from "../dataset/dataset"
import type { Table } from "../dataset/table"

// 描ける表が無い（指していない・指す先が無い・データセットでない・列が無い）
export const NO_TABLE = "no-table"

export function tableIn(used: UsedPages, dataset: string | undefined): Table | typeof NO_TABLE {
  if (dataset === undefined) return NO_TABLE
  const page = used.page(dataset)
  return page === NO_PAGE || page.type !== DATASET.id ? NO_TABLE : tableOfPage(page)
}

// データセットのページ page の表（列が無ければ NO_TABLE）
export function tableOfPage(page: object): Table | typeof NO_TABLE {
  const table = tableOf(page)
  return table.columns.length === 0 ? NO_TABLE : (table as Table)
}
