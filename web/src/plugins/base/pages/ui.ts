// ページの見た目: ページを作るダイアログ・ページの設定のダイアログ・バインダの設定と削除のダイアログ・ページを消すダイアログと、開いている物の設定を開くコマンドのアイコン

import { GEAR_ICON } from "../utils/gear-icon"
import {
  BINDER_DELETE_DIALOG,
  BINDER_SETTINGS_DIALOG,
  BINDER_SETTINGS_OPENED,
  NEW_PAGE_DIALOG,
  PAGE_DELETE_DIALOG,
  PAGE_SETTINGS,
  PAGE_SETTINGS_DIALOG,
  PAGE_SETTINGS_OF,
} from "."
import { BinderDeleteDialog } from "./BinderDeleteDialog"
import { BinderSettingsDialog } from "./BinderSettingsDialog"
import { NewPageDialog } from "./NewPageDialog"
import { PageDeleteDialog } from "./PageDeleteDialog"
import { PageSettingsDialog } from "./PageSettingsDialog"

// 開いている物（ページかバインダ）の設定を開くコマンドのアイコン
export const PAGE_SETTINGS_ICONS = {
  [PAGE_SETTINGS.id]: GEAR_ICON,
  [PAGE_SETTINGS_OF.id]: GEAR_ICON,
  [BINDER_SETTINGS_OPENED.id]: GEAR_ICON,
}

export const PAGE_DIALOG_VIEWS = {
  [PAGE_DELETE_DIALOG.id]: PageDeleteDialog,
  [BINDER_SETTINGS_DIALOG.id]: BinderSettingsDialog,
  [BINDER_DELETE_DIALOG.id]: BinderDeleteDialog,
  [NEW_PAGE_DIALOG.id]: NewPageDialog,
  [PAGE_SETTINGS_DIALOG.id]: PageSettingsDialog,
}

export { PageProblemsView, usePageProblems } from "./PageProblems"
export { PageSettingsDialogView, type PageSettingsDialogViewProps } from "./PageSettingsDialogView"
export { type PaperValue, usePaperControls } from "./PaperControls"
export { pageTypeIconOf } from "./page-type-icon"
export { NO_LINEUP, useNewPage } from "./useNewPage"
