// 道具の切り替え: 呼ばれた所（ステージか、ステージを並べないスクリーン）の道具を、道具の組の回す順（core/def/tool.ts の ToolSetDef）で次の使える道具へ替えるコマンド。道具の組のある所だけに出す
import { NO_TOOL, NO_TOOL_SET, nextTool } from "../../../core/tools"
import { kit } from "../kit"
import { setToolKeeping } from "./bird-back"

export const TOOL_NEXT = kit.defineScreenCommand({
  id: "tool-next",
  shownToVisitors: true,
  title: "Switch tool",
  // 使える道具が無ければ替えない
  run: (ctx, a) => {
    if (ctx.toolSet !== NO_TOOL_SET && ctx.tool !== NO_TOOL)
      setToolKeeping(ctx, a, nextTool(ctx.catalog, ctx.toolSet, ctx.tool, ctx.toolUsable))
  },
  when: ctx => ctx.toolSet !== NO_TOOL_SET,
})
export { BIRD_BACK, TOOL_BEFORE_BIRD } from "./bird-back"
export { SELECT_BIRD_TOOLS } from "./select-bird"
export { HAND_TOOL, SELECT_TOOL } from "./tools"
