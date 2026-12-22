// シーケンス図の印刷区画 1 つのビュー（印刷プレビューと印刷。プレゼンテーションのビューの定義の printSheet）: 印刷の並べ方（print.ts の printLaid）で、見るだけの絵を描く
import { useCoreCatalog } from "../../../../plugin-api/ui"
import { growOf, pageContext } from "../../../base"
import type { PrintSheetProps } from "../../../base/ui"
import { printLaid } from "../print"
import { SequenceLayoutView } from "./SequenceLayoutView"

export function SequenceSheet({ page, paper }: PrintSheetProps) {
  const catalog = useCoreCatalog()
  const laid = printLaid(catalog, page, { setting: pageContext(catalog, page).setting, grow: growOf(catalog, page) })
  return laid && <SequenceLayoutView laid={laid} paper={paper} />
}
