// データの見た目: データのビューとアイコン、編集のダイアログ。末尾で、編集のダイアログの行番号が開く右クリックのメニューを core/catalog.ts に書き足す
import { definePluginUi } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { DATA_PLUGIN } from "."
import { EditDataDialog } from "./DataDialog"
import { DataItemView } from "./DataItemView"
import { DATA, DATA_EDIT_DIALOG } from "./data"
import { DATA_ROW_CONTEXT } from "./grid"
import { kit } from "./kit"
import { MENU_ROW_ICONS } from "./menu-icons"

// ツールボックスのアイコン（見出しの行と罫線の表）
const DATA_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="5" width="16" height="14" rx="1.5" />
    <path d="M4 9.5h16M4 14h16M10 5v14" />
  </svg>
)

export const DATA_UI = definePluginUi(DATA_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [{ id: kit.name("row-context"), title: kit.message("Right-click: data row") }],
  items: { [DATA.id]: { view: DataItemView, icon: DATA_ICON } },
  dialogViews: { [DATA_EDIT_DIALOG.id]: EditDataDialog },
  // データの編集の行番号が開く
  dialogContextMenus: { [DATA_EDIT_DIALOG.id]: [DATA_ROW_CONTEXT] },
  commandIcons: {
    [kit.name("row-add-above")]: MENU_ROW_ICONS.addAbove,
    [kit.name("row-add-below")]: MENU_ROW_ICONS.addBelow,
    [kit.name("row-remove")]: MENU_ICONS.delete,
  },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/data:row-context": { row: number } // データの編集の行（右クリックした行番号の、下書きの行の位置）
  }
}
