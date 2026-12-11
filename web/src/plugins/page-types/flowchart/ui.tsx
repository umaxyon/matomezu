// フローチャートのプラグインの見た目: 流れの向きの設定のコンポーネントと、自動で整列の確認のダイアログ（ページは紙のプレゼンテーションで描くので、プレゼンテーションのビューは無い）
import { definePluginUi } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { FLOWCHART_PLUGIN } from "."
import { AlignDialog } from "./AlignDialog"
import { PAGE_ALIGN_COMMAND, PAGE_ALIGN_DIALOG } from "./actions"
import { ALIGN_ICON } from "./align-icon"
import { FlowDirectionSetting } from "./FlowDirectionSetting"
import { FLOW_DIRECTION, FLOWCHART } from "./flowchart"
import { FLOWCHART_NODE_ICON } from "./node-icon"
import { FlowchartIcon } from "./type-icon"
import { FLOWCHART_SETTINGS } from "./type-settings"

export const FLOWCHART_UI = definePluginUi(FLOWCHART_PLUGIN, {
  pageTypeIcons: { [FLOWCHART.id]: <FlowchartIcon /> },
  enumValueIcons: { [FLOWCHART_NODE_ICON.id]: <FlowchartIcon /> },
  settingViews: { [FLOW_DIRECTION.id]: { control: FlowDirectionSetting } },
  dialogViews: { [PAGE_ALIGN_DIALOG.id]: AlignDialog },
  commandIcons: { [PAGE_ALIGN_COMMAND.id]: ALIGN_ICON, [FLOWCHART_SETTINGS.id]: MENU_ICONS.settings },
})
