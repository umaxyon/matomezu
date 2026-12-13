// AI に見せる、ディレクトリ構成図の描いた結果（read_page に添える。base の aiTruncated・aiBrokenWords・aiColors）: 説明が全部は出ない行と、語の途中で折り返した所（説明も名前も 1 行で折り返さないので、いつも無い）と、行と罫線の描いた色。
// 行の位置は中身の入れ子で決まり、形の大きさのように変えられないので、直すアクションは添えない
import type { CoreCatalog, ItemPage } from "../../../plugin-api"
import {
  type AiBrokenWord,
  type AiColors,
  type AiTruncated,
  growOf,
  ownedPiece,
  pageContext,
  presentationAiColors,
} from "../../base"
import { kit } from "./kit"
import { laidPage } from "./layout"

// 並べた行（根の無いページは空）
const rowsOf = (catalog: CoreCatalog, page: ItemPage) =>
  laidPage(catalog, page, { setting: pageContext(catalog, page).setting, grow: growOf(catalog, page) })

// 説明が … で切れた行と、行が右へ伸びて説明を出さない行
export function dirAiTruncated(catalog: CoreCatalog, page: ItemPage): AiTruncated[] {
  return (rowsOf(catalog, page)?.rows ?? []).flatMap(r =>
    r.noteTruncated ? [{ id: r.id, parts: [ownedPiece(r.id, "description")] }] : [],
  )
}

// 語の途中で折り返した所（字を折り返して描かないので無い）
export const dirAiBrokenWords = (): AiBrokenWord[] => []

// 行（名前と説明の字）と罫線の描いた色（DirView.module.css と同じ。どの行も同じ色で、アイコンは絵の決まった色で描く）
export function dirAiColors(catalog: CoreCatalog, page: ItemPage, setting: (id: string) => unknown): AiColors {
  const laid = rowsOf(catalog, page)
  const kinds = {
    ...(laid && laid.rows.length > 0 ? { row: { text: "var(--dir-text)" } } : {}),
    ...(laid && laid.lines.length > 0 ? { line: { line: "var(--dir-line)" } } : {}),
  }
  return presentationAiColors(catalog, page, setting, kit.id, kinds, [])
}
