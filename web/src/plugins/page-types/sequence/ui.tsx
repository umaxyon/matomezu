// シーケンス図のプラグインの見た目: ビュー・設定のコンポーネント・ページ作成ダイアログに足すペイン・アイコン。
// 末尾で、ビューが開く右クリックのメニューを core/catalog.ts に書き足す
import { definePluginUi, defineWidget } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { SEQUENCE_PLUGIN } from "."
import { SEQUENCE_DIR_ICON } from "./dir-icon"
import { FigureDialog } from "./FigureDialog"
import { LIFELINE_PICTURES, SEQUENCE_TOOL_ICONS, SequenceIcon } from "./icons"
import { kit } from "./kit"
import { NewSequencePane } from "./NewSequencePane"
import { SwitchSetting } from "./SwitchSetting"
import { LIFELINE_FIGURE_DIALOG, SEQUENCE, SEQUENCE_PRESENTATION } from "./sequence"
import { NUMBERS, REPEAT_NAMES } from "./settings"
import { FrameTools } from "./view/FrameTools"
import { SEQUENCE_VIEW } from "./view/ui"

const FRAME_TOOLS = defineWidget({
  id: kit.name("frame-tools"),
  title: kit.message("Frame buttons"),
  slots: ["@matomezu/base:footer-menu-book-tools"],
  view: FrameTools,
})

export const SEQUENCE_UI = definePluginUi(SEQUENCE_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [
    { id: kit.name("sequence-context"), title: kit.message("Right-click: sequence diagram"), kind: "page" },
    { id: kit.name("lifeline-context"), title: kit.message("Right-click: lifeline") },
    { id: kit.name("step-context"), title: kit.message("Right-click: sequence step") },
  ],
  dialogViews: { [LIFELINE_FIGURE_DIALOG.id]: FigureDialog },
  widgets: [FRAME_TOOLS],
  pageTypeIcons: { [SEQUENCE.id]: <SequenceIcon /> },
  newPagePanes: { [SEQUENCE.id]: NewSequencePane },
  enumValueIcons: { ...LIFELINE_PICTURES, [SEQUENCE_DIR_ICON.id]: <SequenceIcon /> },
  presentationViews: { [SEQUENCE_PRESENTATION.id]: SEQUENCE_VIEW },
  settingViews: {
    [NUMBERS.id]: { control: SwitchSetting },
    [REPEAT_NAMES.id]: { control: SwitchSetting },
  },
  toolIcons: SEQUENCE_TOOL_ICONS,
  commandIcons: {
    [kit.name("sequence-settings")]: MENU_ICONS.settings,
    [kit.name("caption-write")]: MENU_ICONS.edit,
    [kit.name("arrow-add")]: MENU_ICONS.addBelow,
    [kit.name("lifeline-new")]: MENU_ICONS.add,
    [kit.name("branch-add")]: MENU_ICONS.add,
    [kit.name("delete")]: MENU_ICONS.delete,
  },
})

declare module "../../../core/catalog" {
  interface WidgetTable {
    "@matomezu/sequence:frame-tools": typeof FRAME_TOOLS
  }
  interface ContextMenuTable {
    "@matomezu/sequence:sequence-context": Record<string, never> // 紙の画面（何も受け取らない）
    "@matomezu/sequence:lifeline-context": Record<string, never> // 名前の箱（右クリックした物を選んでから開くので、何も受け取らない）
    "@matomezu/sequence:step-context": Record<string, never> // シーケンスステップと分岐の区切り（同じく）
  }
}
