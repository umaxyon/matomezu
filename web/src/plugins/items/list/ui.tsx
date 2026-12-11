// リストの見た目: リストのビューとアイコン、リストの追加と設定のダイアログ、行の追加と編集のダイアログ。
// 末尾で、リストのビューが開く行の右クリックのメニューを core/catalog.ts に書き足す
import { definePluginUi } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { LIST_PLUGIN } from "."
import { kit } from "./kit"
import { AddListDialog, EditListDialog } from "./ListDialog"
import { ListView } from "./ListView"
import { LIST, LIST_ADD_DIALOG, LIST_EDIT_DIALOG, ROW_ADD_DIALOG, ROW_CONTEXT, ROW_EDIT_DIALOG } from "./list"
import { AddRowDialog, EditRowDialog } from "./RowDialog"

// ツールボックスのアイコン（見出しの帯と、点の付いた行）
const LIST_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="1.5" />
    <path d="M4 8.5h16M8 12.5h8M8 16h8" />
  </svg>
)

const LIST_ITEM_UI = { view: ListView, icon: LIST_ICON, contextMenus: [ROW_CONTEXT] } as const
const LIST_DIALOG_VIEWS = {
  [LIST_ADD_DIALOG.id]: AddListDialog,
  [LIST_EDIT_DIALOG.id]: EditListDialog,
  [ROW_ADD_DIALOG.id]: AddRowDialog,
  [ROW_EDIT_DIALOG.id]: EditRowDialog,
}

export const LIST_UI = definePluginUi(LIST_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [{ id: kit.name("row-context"), title: kit.message("Right-click: list row") }],
  items: { [LIST.id]: LIST_ITEM_UI },
  dialogViews: LIST_DIALOG_VIEWS,
  commandIcons: {
    [kit.name("list-add-row-below")]: MENU_ICONS.addBelow,
    [kit.name("list-edit-row")]: MENU_ICONS.edit,
    [kit.name("list-delete-row")]: MENU_ICONS.delete,
  },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/list:row-context": { list: string; row: string } // リストの行（右クリックした行と、そのリストの id）
  }
}
