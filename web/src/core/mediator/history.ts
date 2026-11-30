// 戻せないタイプ（mediator/table.ts の IrreversibleTypeDef）を当てる所: 画面の履歴に入れない行を選ぶ
import type { CoreCatalog } from "../core-catalog"
import type { HistoryStep } from "../history"
import { sameData } from "../same"

// 画面の履歴の段の形の変わり rows（前と後）のうち、画面の履歴に入れない行の id: 戻せないタイプのバインダを作る・完全に消す行と、
// そのタイプのページを作る・変える・完全に消す行（ゴミ箱やほかのブックへ動くだけなら、その物の行は変わらないので当たらない）。無ければ空
export function irreversibleRowsIn(
  catalog: Pick<CoreCatalog, "irreversibleTypes">,
  rows: Pick<HistoryStep, "pages" | "folders">,
): readonly string[] {
  const types = catalog.irreversibleTypes
  if (types.size === 0) return []
  const page = (r: unknown) => typeof r === "object" && r !== null && types.has((r as { type?: string }).type ?? "")
  const binder = (r: unknown) =>
    typeof r === "object" &&
    r !== null &&
    (r as { folderRole?: string }).folderRole === "binder" &&
    types.has((r as { pageType?: string }).pageType ?? "")
  const pages = Object.entries(rows.pages).flatMap(([id, r]) =>
    !sameData(r.before, r.after) && (page(r.before) || page(r.after)) ? [id] : [],
  )
  const folders = Object.entries(rows.folders).flatMap(([id, r]) =>
    (r.before === "none" && binder(r.after)) || (r.after === "none" && binder(r.before)) ? [id] : [],
  )
  return [...pages, ...folders]
}
