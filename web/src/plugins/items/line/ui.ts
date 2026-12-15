// 線の見た目: 形の並びを包むラインビュー（ui/connector.ts）、線の編集のダイアログ、線の既定の通り方の設定のコンポーネント
import { type ConnectorUi, definePluginUi } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { LINE_PLUGIN } from "."
import { ROUTE_ICONS } from "./icons"
import { kit } from "./kit"
import { EditLineDialog } from "./LineDialog"
import { LineView } from "./LineView"
import { LINE, LINE_EDIT_DIALOG, LINE_ROUTE } from "./line"
import { LINE_CONTEXT } from "./menu"
import { RouteSetting } from "./RouteSetting"

const LINE_CONNECTOR_UI = {
  view: LineView,
  contextMenus: [LINE_CONTEXT],
} as const satisfies ConnectorUi

const LINE_DIALOG_VIEWS = { [LINE_EDIT_DIALOG.id]: EditLineDialog }

const LINE_SETTING_VIEWS = { [LINE_ROUTE.id]: { control: RouteSetting } }

export const LINE_UI = definePluginUi(LINE_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [{ id: kit.name("line-context"), title: kit.message("Right-click: line") }],
  connectors: { [LINE.id]: LINE_CONNECTOR_UI },
  settingViews: LINE_SETTING_VIEWS,
  dialogViews: LINE_DIALOG_VIEWS,
  commandIcons: {
    [kit.name("line-edit")]: MENU_ICONS.settings,
    [kit.name("line-draw")]: ROUTE_ICONS.elbow, // 接点ハンドルから離したときに、どのつなぐもので引くかを選ぶメニュー
  },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/line:line-context": { item: string } // 線（右クリックした線の id）
  }
}
