// ウィジェット draw-page（裏窓の UI マッピング（drawPageLayout）が根に置く）: 裏窓で、名指されたページを印刷と同じ見た目で描く（DrawPageView.tsx）
import { defineWidget } from "../../../ui/layout"
import { SHEET_LAYERS } from "../print-preview/slots"
import { DRAW_PAGE_ID, DrawPageView } from "./DrawPageView"

export const DRAW_PAGE = defineWidget({
  id: DRAW_PAGE_ID,
  slots: ["root"],
  opens: [SHEET_LAYERS], // 名指されたページ（ScrapSheet）が、ページの中身のレイヤーを描く
  view: DrawPageView,
})
