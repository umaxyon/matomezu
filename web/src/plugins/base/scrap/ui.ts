// スクラップの見た目の、base の側: 切り抜くダイアログ（ScrapCutDialog.tsx）・スクラップルックのダイアログ（ScrapLookDialog.tsx）・運ぶ間の見張り（carry.tsx）・スクラップトレイを開くフッタのボタン（ScrapTrayButton.tsx）・スクラップトレイのフォルダのビュー（ScrapTrayView.tsx）の定義
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { defineSystemFolderView } from "../library/folder-view"
import { SHEET_LAYERS } from "../print-preview/slots"
import { STAGE_SLOTS } from "../workspace/ui"
import { SCRAP_CUT_DIALOG, SCRAP_LOOK_DIALOG, SCRAP_REMOVE_DIALOG, SCRAP_TRAY } from "."
import { ScrapCarry } from "./carry"
import { ScrapCutDialog } from "./ScrapCutDialog"
import { ScrapLookDialog } from "./ScrapLookDialog"
import { ScrapRemoveDialog } from "./ScrapRemoveConfirm"
import { ScrapTrayButton } from "./ScrapTrayButton"
import { ScrapTrayView } from "./ScrapTrayView"

export const SCRAP_DIALOG_VIEWS = {
  [SCRAP_CUT_DIALOG.id]: ScrapCutDialog,
  [SCRAP_LOOK_DIALOG.id]: ScrapLookDialog,
  [SCRAP_REMOVE_DIALOG.id]: ScrapRemoveDialog,
}

// スクラップトレイ（書庫のシステムフォルダ）の中身の代わりに出す、サムネイルの一覧
export const SCRAP_TRAY_FOLDER_VIEW = defineSystemFolderView({
  id: kit.name("scrap-tray-view"),
  folder: SCRAP_TRAY.id,
  opens: [SHEET_LAYERS], // サムネイル（ScrapView）が、ページの中身のレイヤーを描く
  view: ScrapTrayView,
})

// スクラップルックから掴んだスクラップを運んでいる間の、置く先のステージの見張り（何も描かない。carry.tsx）
export const SCRAP_CARRY = defineWidget({
  id: kit.name("scrap-carry"),
  title: kit.message("Carried scrap"),
  slots: STAGE_SLOTS,
  view: ScrapCarry,
})

export const SCRAP_TRAY_BUTTON = defineWidget({
  id: kit.name("scrap-tray-button"),
  title: kit.message("Scrap tray"),
  slots: STAGE_SLOTS,
  view: ScrapTrayButton,
})

export { type FileDrop, useFileDrop, useFilePasteAt } from "./file-drop"
export { SCRAP_ICONS } from "./icons"
export { ScrapForm } from "./ScrapForm"
export { DRAWN_VIEW_CHECK, ScrapView, type ScrapViewProps } from "./ScrapView"
