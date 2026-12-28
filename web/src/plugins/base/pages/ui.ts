// ページの見た目: ページ作成ダイアログ・基本設定のダイアログ・バインダの設定と削除のダイアログ・ページを消すダイアログと、開いている物の設定を開くコマンドのアイコン

import { GEAR_ICON } from "../utils/gear-icon"
import { MENU_ICONS } from "../utils/menu-icons"
import {
  BINDER_DELETE,
  BINDER_DELETE_DIALOG,
  BINDER_DUPLICATE_COMMAND,
  BINDER_SETTINGS,
  BINDER_SETTINGS_DIALOG,
  BINDER_SETTINGS_OPENED,
  BOOK_SETTINGS,
  NEW_PAGE_DIALOG,
  PAGE_ADD_AFTER,
  PAGE_BOOK_SETTINGS,
  PAGE_BOOK_SETTINGS_DIALOG,
  PAGE_DELETE,
  PAGE_DELETE_DIALOG,
  PAGE_DUPLICATE_COMMAND,
  PAGE_SETTINGS,
  PAGE_SETTINGS_OF,
  REFERENCE_DELETE,
  REFERENCE_SOURCE,
  TYPE_SETTINGS_DIALOG,
} from "."
import { BinderDeleteDialog } from "./BinderDeleteDialog"
import { BinderSettingsDialog } from "./BinderSettingsDialog"
import { NewPageDialog } from "./NewPageDialog"
import { PageBookSettingsDialog } from "./PageBookSettingsDialog"
import { PageDeleteDialog } from "./PageDeleteDialog"
import { TypeSettingsDialog } from "./TypeSettingsDialog"

// 開いている物（ページ・ブック・バインダ）の設定を開くコマンドのアイコン
export const PAGE_SETTINGS_ICONS = {
  [PAGE_SETTINGS.id]: GEAR_ICON,
  [PAGE_SETTINGS_OF.id]: GEAR_ICON,
  [PAGE_BOOK_SETTINGS.id]: GEAR_ICON,
  [BINDER_SETTINGS_OPENED.id]: GEAR_ICON,
  [BOOK_SETTINGS.id]: GEAR_ICON,
  // ページタブ・バインダのタブ・ページ一覧・参照の右クリックのメニューの行（背景を編集は stage が結ぶ）
  [PAGE_DUPLICATE_COMMAND.id]: MENU_ICONS.duplicate,
  [PAGE_DELETE.id]: MENU_ICONS.delete,
  [PAGE_ADD_AFTER.id]: MENU_ICONS.add,
  [BINDER_SETTINGS.id]: MENU_ICONS.settings,
  [BINDER_DUPLICATE_COMMAND.id]: MENU_ICONS.duplicate,
  [BINDER_DELETE.id]: MENU_ICONS.delete,
  [REFERENCE_SOURCE.id]: MENU_ICONS.source,
  [REFERENCE_DELETE.id]: MENU_ICONS.delete,
}

export const PAGE_DIALOG_VIEWS = {
  [PAGE_DELETE_DIALOG.id]: PageDeleteDialog,
  [BINDER_SETTINGS_DIALOG.id]: BinderSettingsDialog,
  [BINDER_DELETE_DIALOG.id]: BinderDeleteDialog,
  [NEW_PAGE_DIALOG.id]: NewPageDialog,
  [PAGE_BOOK_SETTINGS_DIALOG.id]: PageBookSettingsDialog,
  [TYPE_SETTINGS_DIALOG.id]: TypeSettingsDialog,
}

export { PagePaneHost, type PagePaneHostProps } from "./PagePaneHost"
export { type PaperValue, usePaperControls } from "./PaperControls"
export { pageTypeIconOf } from "./page-type-icon"
export { useSettingControls } from "./SettingControls"
export { useNewPage } from "./useNewPage"
