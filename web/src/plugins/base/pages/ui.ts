// ページの見た目: ページ作成ダイアログ・基本設定のダイアログ・バインダの設定と削除のダイアログ・ページを消すダイアログと、開いている物の設定を開くコマンドのアイコン

import { kit } from "../kit"
import { GEAR_ICON } from "../utils/gear-icon"
import { MENU_ICONS } from "../utils/menu-icons"
import {
  BINDER_DELETE_DIALOG,
  BINDER_SETTINGS_DIALOG,
  BINDER_SETTINGS_OPENED,
  NEW_PAGE_DIALOG,
  PAGE_BOOK_SETTINGS,
  PAGE_BOOK_SETTINGS_DIALOG,
  PAGE_DELETE_DIALOG,
  PAGE_SETTINGS,
  PAGE_SETTINGS_OF,
  TYPE_SETTINGS_DIALOG,
} from "."
import { BinderDeleteDialog } from "./BinderDeleteDialog"
import { BinderSettingsDialog } from "./BinderSettingsDialog"
import { MENU_ROW_ICONS } from "./menu-icons"
import { NewPageDialog } from "./NewPageDialog"
import { PageBookSettingsDialog } from "./PageBookSettingsDialog"
import { PageDeleteDialog } from "./PageDeleteDialog"
import { TypeSettingsDialog } from "./TypeSettingsDialog"

// 開いている物（ページかバインダ）の設定を開くコマンドのアイコン
export const PAGE_SETTINGS_ICONS = {
  [PAGE_SETTINGS.id]: GEAR_ICON,
  [PAGE_SETTINGS_OF.id]: GEAR_ICON,
  [PAGE_BOOK_SETTINGS.id]: GEAR_ICON,
  [BINDER_SETTINGS_OPENED.id]: GEAR_ICON,
  // ページタブ・バインダのタブ・ページ一覧・参照の右クリックのメニューの行
  [kit.name("page-duplicate")]: MENU_ICONS.duplicate,
  [kit.name("page-delete")]: MENU_ICONS.delete,
  [kit.name("page-add-after")]: MENU_ICONS.add,
  [kit.name("background-edit")]: MENU_ROW_ICONS.background,
  [kit.name("binder-settings")]: MENU_ICONS.settings,
  [kit.name("binder-duplicate")]: MENU_ICONS.duplicate,
  [kit.name("binder-delete")]: MENU_ICONS.delete,
  [kit.name("reference-source")]: MENU_ICONS.source,
  [kit.name("reference-delete")]: MENU_ICONS.delete,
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
export { NO_LINEUP, useNewPage } from "./useNewPage"
