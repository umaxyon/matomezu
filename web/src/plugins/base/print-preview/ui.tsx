// 印刷プレビューの見た目: 設定の項目のビュー、フッタメニューの開くボタン、右サイドパネルの中身、ステージに浮かべるスクロールバー

import { useMessages } from "../../../ui/i18n"
import { defineWidget } from "../../../ui/layout"
import type { SettingControlProps } from "../../../ui/plugin"
import { ChoiceText } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { RIGHT_SIDE_PANEL } from "../right-side-panel/slots"
import { ChoiceSetting } from "../settings/ChoiceSetting"
import { STAGE_BODY } from "../workspace/slots"
import { STAGE_SLOTS } from "../workspace/ui"
import { PreviewScrollbars } from "./PreviewScrollbars"
import { PrintCheckPanel } from "./PrintCheckPanel"
import { PrintPreviewButton } from "./PrintPreviewButton"
import { PrintPreviewPanel } from "./PrintPreviewPanel"
import { PRINT_CHECK_PANEL_ID, PRINT_PREVIEW_PANEL_ID } from "./panel-id"
import { SheetContent } from "./SheetLayers"
import { ShownSetting } from "./ShownSetting"
import {
  BACKGROUND_PRINT,
  type BackgroundPrint,
  PRINT_PREVIEW_BOOK_NAME,
  PRINT_PREVIEW_FLOW,
  PRINT_PREVIEW_ORDER,
  PRINT_PREVIEW_PAGE_NAME,
  PRINT_PREVIEW_SHEET_NUMBERS,
  type SheetFlow,
  type SheetOrder,
} from "./settings"
import { SHEET_LAYERS } from "./slots"

function FlowSetting(props: SettingControlProps<SheetFlow>) {
  const t = useMessages(kit)
  const options = [
    { value: "column" as const, label: t("Vertical"), icon: <ChoiceText>{t("Vertical")}</ChoiceText> },
    { value: "row" as const, label: t("Horizontal"), icon: <ChoiceText>{t("Horizontal")}</ChoiceText> },
  ]
  return <ChoiceSetting {...props} options={options} />
}

function OrderSetting(props: SettingControlProps<SheetOrder>) {
  const t = useMessages(kit)
  const options = [
    { value: "across" as const, label: t("Across first"), icon: <ChoiceText>{t("Across first")}</ChoiceText> },
    { value: "down" as const, label: t("Down first"), icon: <ChoiceText>{t("Down first")}</ChoiceText> },
  ]
  return <ChoiceSetting {...props} options={options} />
}

function BackgroundPrintSetting(props: SettingControlProps<BackgroundPrint>) {
  const t = useMessages(kit)
  const options = [
    {
      value: "auto" as const,
      label: t("Background if filled"),
      icon: <ChoiceText>{t("Background if filled")}</ChoiceText>,
    },
    {
      value: "always" as const,
      label: t("Background always"),
      icon: <ChoiceText>{t("Background always")}</ChoiceText>,
    },
    { value: "never" as const, label: t("Background never"), icon: <ChoiceText>{t("Background never")}</ChoiceText> },
  ]
  return <ChoiceSetting {...props} options={options} />
}

export const PRINT_PREVIEW_SETTING_VIEWS = {
  [BACKGROUND_PRINT.id]: { control: BackgroundPrintSetting },
  [PRINT_PREVIEW_FLOW.id]: { control: FlowSetting },
  [PRINT_PREVIEW_ORDER.id]: { control: OrderSetting },
  [PRINT_PREVIEW_SHEET_NUMBERS.id]: { control: ShownSetting },
  [PRINT_PREVIEW_BOOK_NAME.id]: { control: ShownSetting },
  [PRINT_PREVIEW_PAGE_NAME.id]: { control: ShownSetting },
}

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
