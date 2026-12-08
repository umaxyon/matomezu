// 道具の切り替えのウィジェット: 今の道具を見せ、押すと次の道具に回す。部品 ToolSwitch は、道具を使うスクリーンが自分の所に描くのにも使う
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { STAGE_SLOTS } from "../workspace/ui"
import { ToolSwitchView } from "./ToolSwitchView"

export { inStandLayer } from "../stand/layer"
export { ToolSwitch } from "./ToolSwitchView"
export { NO_TOOL_PLACE, onToolView, pressesControl, useToolPlace, WhileTool } from "./tool-layer"

export const TOOL_SWITCH = defineWidget({
  id: kit.name("tool-switch"),
  title: kit.message("Tool switch"),
  slots: STAGE_SLOTS,
  view: ToolSwitchView,
})

export { TOOL_ICONS } from "./icons"
