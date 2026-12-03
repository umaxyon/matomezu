// 道具の切り替えのウィジェット: 今の道具を手前に見せ、押すと次の道具に回す
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { STAGE_SLOTS } from "../workspace/ui"
import { ToolSwitchView } from "./ToolSwitchView"

export const TOOL_SWITCH = defineWidget({
  id: kit.name("tool-switch"),
  title: kit.message("Tool switch"),
  slots: STAGE_SLOTS,
  view: ToolSwitchView,
})

export { TOOL_ICONS } from "./icons"
