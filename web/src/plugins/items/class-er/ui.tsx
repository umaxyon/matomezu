// クラス図・ER 図の見た目: 箱のビューとアイコン、箱と行のダイアログ、行の右クリックのメニュー。
// 末尾で、箱のビューが開く行の右クリックのメニューを core/catalog.ts に書き足す
import { definePluginUi } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { CLASS_ER_PLUGIN } from "."
import { ClassView, TableView } from "./BoxView"
import {
  CLASS,
  CLASS_ADD_DIALOG,
  CLASS_EDIT_DIALOG,
  CLASS_ER_DISPLAY,
  ROW_ADD_DIALOG,
  ROW_CONTEXT,
  ROW_EDIT_DIALOG,
  TABLE,
  TABLE_ADD_DIALOG,
  TABLE_EDIT_DIALOG,
} from "./boxes"
import {
  AddClassDialog,
  AddRowDialog,
  AddTableDialog,
  EditClassDialog,
  EditRowDialog,
  EditTableDialog,
} from "./Dialogs"
import { DisplaySetting } from "./DisplaySetting"
import { kit } from "./kit"

// ツールボックスのアイコン: クラスは見出しと 2 つの区画、テーブルは見出しとキーの印の付いた列
const CLASS_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="3" width="16" height="18" rx="1" />
    <path d="M4 8h16M4 14h16M7 11h8M7 17h6" />
  </svg>
)
const TABLE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="3" width="16" height="18" rx="1" />
    <path d="M4 8h16M9 8v13M6 11.5h1M11 11.5h6M11 15h6M11 18.5h4" />
  </svg>
)

export const CLASS_ER_UI = definePluginUi(CLASS_ER_PLUGIN, {
  contextMenus: [{ id: ROW_CONTEXT, title: kit.message("Right-click: class or table row") }],
  items: {
    [CLASS.id]: { view: ClassView, icon: CLASS_ICON, contextMenus: [ROW_CONTEXT] },
    [TABLE.id]: { view: TableView, icon: TABLE_ICON, contextMenus: [ROW_CONTEXT] },
  },
  settingViews: { [CLASS_ER_DISPLAY.id]: { control: DisplaySetting } },
  dialogViews: {
    [CLASS_ADD_DIALOG.id]: AddClassDialog,
    [CLASS_EDIT_DIALOG.id]: EditClassDialog,
    [TABLE_ADD_DIALOG.id]: AddTableDialog,
    [TABLE_EDIT_DIALOG.id]: EditTableDialog,
    [ROW_ADD_DIALOG.id]: AddRowDialog,
    [ROW_EDIT_DIALOG.id]: EditRowDialog,
  },
  commandIcons: {
    [kit.name("box-edit-row")]: MENU_ICONS.edit,
    [kit.name("box-delete-row")]: MENU_ICONS.delete,
  },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/class-er:row-context": { box: string; row: string } // クラスの箱かテーブルの箱の行（右クリックした行と、その箱の id）
  }
}
