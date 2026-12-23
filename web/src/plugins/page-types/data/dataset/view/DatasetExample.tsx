// 作例のデータセットを見るだけに出すビュー（プレゼンテーションのビューの定義の exampleView）: 渡されたページの表だけを描く。
// 見るだけで、切れた字の続きを見る手が無いので、列の幅は中の字に合わせて広げる
import type { ItemPage } from "../../../../../plugin-api"
import { tableOf } from "../dataset"
import { NO_ADDED, shownRows } from "../sheet"
import styles from "./DatasetExample.module.css"
import { SheetTable } from "./SheetTable"

export function DatasetExample({ page }: { page: ItemPage }) {
  const table = tableOf(page)
  return (
    <div className={styles.example}>
      <SheetTable columns={table.columns} rows={shownRows(table, NO_ADDED)} />
    </div>
  )
}
