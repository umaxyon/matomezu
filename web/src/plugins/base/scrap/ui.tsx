// スクラップの見た目の、base の側: 切り抜くダイアログ（ScrapCutDialog.tsx）と、スクラップトレイ（左サイドパネルのタブ）と、それを開くボタン（ScrapTray.tsx）の定義
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { defineLeftSidePanelTab } from "../left-side-panel/ui"
import { defineSystemFolderView } from "../library/folder-view"
import { SHEET_LAYERS } from "../print-preview/slots"
import { STAGE_SLOTS } from "../workspace/ui"
import { SCRAP_CUT_DIALOG, SCRAP_PREVIEW_DIALOG, SCRAP_TRAY } from "."
import { ScrapCarry } from "./carry"
import { ScrapCutDialog } from "./ScrapCutDialog"
import { ScrapPreviewDialog } from "./ScrapPreviewDialog"
import { ScrapTrayButton, ScrapTrayView } from "./ScrapTray"
import { ScrapTrayFolder } from "./ScrapTrayFolder"
import { SCRAP_TRAY_TAB_ID } from "./tab-id"

export const SCRAP_TRAY_TAB = defineLeftSidePanelTab<typeof SCRAP_TRAY_TAB_ID>({
  id: SCRAP_TRAY_TAB_ID,
  title: kit.message("Scrap tray"),
  scope: "stage",
  opens: [SHEET_LAYERS], // 一覧の絵（ScrapView）が、ページの中身のレイヤーを描く
  view: ScrapTrayView,
})

export const SCRAP_DIALOG_VIEWS = {
  [SCRAP_CUT_DIALOG.id]: ScrapCutDialog,
  [SCRAP_PREVIEW_DIALOG.id]: ScrapPreviewDialog,
}

// スクラップトレイ（書庫のシステムフォルダ）の中身の代わりに出す、サムネイルの一覧
export const SCRAP_TRAY_FOLDER_VIEW = defineSystemFolderView({
  id: kit.name("scrap-tray-view"),
  folder: SCRAP_TRAY.id,
  opens: [SHEET_LAYERS], // サムネイル（ScrapView）が、ページの中身のレイヤーを描く
  view: ScrapTrayFolder,
})

// プレビューから掴んだスクラップを運んでいる間の、置く先のステージの見張り（何も描かない。carry.tsx）
export const SCRAP_CARRY = defineWidget({
  id: kit.name("scrap-carry"),
  slots: STAGE_SLOTS,
  view: ScrapCarry,
})

export const SCRAP_TRAY_BUTTON = defineWidget({
  id: kit.name("scrap-tray-button"),
  slots: STAGE_SLOTS,
  opens: SCRAP_TRAY_TAB.opens,
  view: ScrapTrayButton,
})

export { useScrapCarried } from "./carry"
export { type FileDrop, useFileDrop, useFilePasteAt } from "./file-drop"
export { ScrapForm } from "./ScrapForm"
export { ScrapView, type ScrapViewProps } from "./ScrapView"
