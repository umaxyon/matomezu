// AI に見せる、ディレクトリ構成図の描いた結果（read_page に添える。base の aiTruncated と aiColors）: 説明が全部は出ない行と、行と罫線の描いた色。
// 行の位置は中身の入れ子で決まり、形の大きさのように変えられないので、要る大きさは添えない
import type { CoreCatalog, ItemPage } from "../../../plugin-api"
import {
  type AiColors,
  type AiTruncated,
  type DrawnPaint,
  drawnAiColors,
  growOf,
  pageContext,
  type UserSetting,
} from "../../base"
import { kit } from "./kit"
import { laidPage } from "./layout"

// 並べた行（根の無いページは空）
const rowsOf = (catalog: CoreCatalog, page: ItemPage) =>
  laidPage(catalog, page, { setting: pageContext(catalog, page).setting, grow: growOf(catalog, page) })

// 説明が … で切れた行と、行が右へ伸びて説明を出さない行
export function dirAiTruncated(catalog: CoreCatalog, page: ItemPage): AiTruncated[] {
  return (rowsOf(catalog, page)?.rows ?? []).flatMap(r => (r.noteCut ? [{ id: r.id, parts: ["description"] }] : []))
}

// 行（名前と説明の字）と罫線の描いた色（DirView.module.css と同じ。アイコンは絵の決まった色で描く）
export function dirAiColors(catalog: CoreCatalog, page: ItemPage, setting: UserSetting): AiColors {
  const laid = rowsOf(catalog, page)
  const drawn: DrawnPaint[] = [
    ...(laid?.rows ?? []).map(r => ({ id: r.id, kind: "row", roles: { text: "var(--dir-text)" } })),
    ...(laid && laid.lines.length > 0 ? [{ id: "line", kind: "line", roles: { line: "var(--dir-line)" } }] : []),
  ]
  return drawnAiColors(catalog, page, setting, kit.id, drawn)
}
