// 印刷プレビューの見た目: 設定の項目のビュー、フッタメニューの開くボタン、右サイドパネルの中身、ステージに浮かべるスクロールバー、右クリックのメニューの行のアイコン

import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { RIGHT_SIDE_PANEL } from "../right-side-panel/slots"
import { STAGE_BODY } from "../workspace/slots"
import { STAGE_SLOTS } from "../workspace/ui"
import { PRINT_PREVIEW_OF } from "."
import { BackgroundPrintSetting, FlowSetting, OrderSetting } from "./ChoiceSettings"
import { PreviewScrollbars } from "./PreviewScrollbars"
import { PrintCheckPanel } from "./PrintCheckPanel"
import { PrintPreviewButton } from "./PrintPreviewButton"
import { PrintPreviewPanel } from "./PrintPreviewPanel"
import { PRINT_CHECK_PANEL_ID, PRINT_PREVIEW_PANEL_ID } from "./panel-id"
import { PRINTER_ICON } from "./printer-icon"
import { SheetContent } from "./SheetLayers"
import { ShownSetting } from "./ShownSetting"
import {
  PRINT_PREVIEW_BACKGROUND,
  PRINT_PREVIEW_BOOK_NAME,
  PRINT_PREVIEW_FLOW,
  PRINT_PREVIEW_ORDER,
  PRINT_PREVIEW_PAGE_NAME,
  PRINT_PREVIEW_SHEET_NUMBERS,
} from "./settings"
import { SHEET_LAYERS } from "./slots"

export const PRINT_PREVIEW_SETTING_VIEWS = {
  [PRINT_PREVIEW_FLOW.id]: { control: FlowSetting },
  [PRINT_PREVIEW_ORDER.id]: { control: OrderSetting },
  [PRINT_PREVIEW_SHEET_NUMBERS.id]: { control: ShownSetting },
  [PRINT_PREVIEW_BOOK_NAME.id]: { control: ShownSetting },
  [PRINT_PREVIEW_PAGE_NAME.id]: { control: ShownSetting },
  [PRINT_PREVIEW_BACKGROUND.id]: { control: BackgroundPrintSetting },
}

// ページのタブ・ページ一覧の右クリックの「印刷プレビュー」の行のアイコン
export const PRINT_PREVIEW_ICONS = { [PRINT_PREVIEW_OF.id]: PRINTER_ICON }

export const PRINT_PREVIEW_BUTTON = defineWidget({
  id: kit.name("print-preview-button"),
  title: kit.message("Print preview"),
  slots: STAGE_SLOTS,
  view: PrintPreviewButton,
})

// 印刷プレビューのスクロールバー（ステージの枠に浮かべる。印刷プレビューの間だけ出す）
export const PRINT_PREVIEW_SCROLLBARS = defineWidget({
  id: kit.name("print-preview-scrollbars"),
  slots: [STAGE_BODY],
  view: PreviewScrollbars,
})

// 印刷の前のチェックの右サイドパネルの中身（幅は 280px で固定。選択には従わない）
export const PRINT_CHECK_PANEL = defineWidget({
  id: PRINT_CHECK_PANEL_ID,
  slots: [RIGHT_SIDE_PANEL],
  rightSidePanel: { width: 280 },
  view: PrintCheckPanel,
})

// 印刷プレビューの右サイドパネルの中身（幅は 280px で固定。選択には従わない）
export const PRINT_PREVIEW_PANEL = defineWidget({
  id: PRINT_PREVIEW_PANEL_ID,
  slots: [RIGHT_SIDE_PANEL],
  rightSidePanel: { width: 280 },
  view: PrintPreviewPanel,
})

// 印刷区画の中のレイヤー（スロット sheet-layers）: ページの中身（ページのタイプのプレゼンテーションの printSheet）
export const SHEET_CONTENT = defineWidget({ id: kit.name("sheet-content"), slots: [SHEET_LAYERS], view: SheetContent })

export { drawnScaleOf } from "./drawn-scale"
export { NOT_MEASURED, type PrintMeasured } from "./measures-state"
export { usePrintHold } from "./print-hold"
export type { PrintMeasureProps, PrintSheetProps } from "./sheet-props"
