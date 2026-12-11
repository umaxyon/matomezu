// ツリーのプラグインの見た目: ツリーのビュー・伸びる向き・節の大きさ・節の形・線の形の設定のコンポーネント・ページを作るダイアログ・節の大きさと色のダイアログ・編集の道具のアイコン。
// 末尾で、ツリーのビューが開く右クリックのメニューを core/catalog.ts に書き足す
import { definePluginUi } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { TREE_PLUGIN } from "."
import { GrowSetting } from "./GrowSetting"
import { GROW } from "./grow"
import { TREE_TOOL_ICONS } from "./icons"
import { kit } from "./kit"
import { LineShapeSetting } from "./LineShapeSetting"
import { LINE_SHAPE } from "./line-shape"
import { MENU_ROW_ICONS } from "./menu-icons"
import { NewTreePageDialog } from "./NewTreePageDialog"
import { NodeShapeSetting } from "./NodeShapeSetting"
import { NodeSizeDialog } from "./NodeSizeDialog"
import { NodeSizeSetting } from "./NodeSizeSetting"
import { TREE_NODE_ICON } from "./node-icon"
import { NODE_SHAPE } from "./shape"
import { NODE_SIZE } from "./size"
import { TreeRootSettings } from "./TreeRootSettings"
import { NEW_TREE_PAGE_DIALOG, NODE_SIZE_DIALOG, TREE, TREE_PRESENTATION } from "./tree"
import { TreeIcon } from "./type-icon"
import { TREE_VIEW } from "./view/ui"

export const TREE_UI = definePluginUi(TREE_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [
    { id: kit.name("tree-context"), title: kit.message("Right-click: tree"), kind: "page" },
    { id: kit.name("node-context"), title: kit.message("Right-click: tree node") },
  ],
  pageTypeIcons: { [TREE.id]: <TreeIcon /> },
  pageSettingsPanes: { [TREE.id]: TreeRootSettings },
  enumValueIcons: { [TREE_NODE_ICON.id]: <TreeIcon /> },
  presentationViews: { [TREE_PRESENTATION.id]: TREE_VIEW },
  settingViews: {
    [GROW.id]: { control: GrowSetting },
    [NODE_SIZE.id]: { control: NodeSizeSetting },
    [NODE_SHAPE.id]: { control: NodeShapeSetting },
    [LINE_SHAPE.id]: { control: LineShapeSetting },
  },
  dialogViews: {
    [NEW_TREE_PAGE_DIALOG.id]: NewTreePageDialog,
    [NODE_SIZE_DIALOG.id]: NodeSizeDialog,
  },
  toolIcons: TREE_TOOL_ICONS,
  commandIcons: {
    [kit.name("tree-settings")]: MENU_ICONS.settings,
    [kit.name("node-edit")]: MENU_ICONS.edit,
    [kit.name("node-color-edit")]: MENU_ROW_ICONS.color,
    [kit.name("node-size-edit")]: MENU_ROW_ICONS.size,
    [kit.name("node-cut")]: MENU_ICONS.cut,
    [kit.name("node-copy")]: MENU_ICONS.copy,
    [kit.name("node-paste")]: MENU_ICONS.paste,
    [kit.name("node-delete")]: MENU_ICONS.delete,
  },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/tree:tree-context": Record<string, never> // 紙の画面（何も受け取らない）
    "@matomezu/tree:node-context": Record<string, never> // 節（右クリックした節を選んでから開くので、何も受け取らない）
  }
}
