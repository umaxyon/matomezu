// 図面のプラグインの見た目: 自動で整列の確認のダイアログ（図面のページは紙のプレゼンテーションで描くので、結ぶビューは無い）
import { definePluginUi } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { DRAWING_PLUGIN } from "."
import { AlignDialog } from "./AlignDialog"
import { PAGE_ALIGN_COMMAND, PAGE_ALIGN_DIALOG } from "./actions"
import { DRAWING } from "./drawing"
import { DRAWING_NODE_ICON } from "./node-icon"
import { DrawingIcon } from "./type-icon"
import { DRAWING_SETTINGS } from "./type-settings"

export const DRAWING_UI = definePluginUi(DRAWING_PLUGIN, {
  pageTypeIcons: { [DRAWING.id]: <DrawingIcon /> },
  enumValueIcons: { [DRAWING_NODE_ICON.id]: <DrawingIcon /> },
  dialogViews: { [PAGE_ALIGN_DIALOG.id]: AlignDialog },
  commandIcons: { [PAGE_ALIGN_COMMAND.id]: MENU_ICONS.align, [DRAWING_SETTINGS.id]: MENU_ICONS.settings },
})
