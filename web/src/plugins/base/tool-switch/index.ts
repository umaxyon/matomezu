// 道具の切り替え: そのステージの道具を、道具の組の回す順（core/def/tool.ts の ToolSetDef）で次の使える道具へ替えるコマンド。道具の組のあるステージだけに出す
import { NO_TOOL, nextTool, toolIn, toolSetOf } from "../../../core/tools"
import { toolsOfContext } from "../../../store/commands/def"
import { kit } from "../kit"

export const TOOL_NEXT = kit.defineCommand({
  id: "tool-next",
  shownToVisitors: true,
  title: "Switch tool",
  run: (ctx, a) => {
    const set = toolSetOf(ctx.catalog, ctx.stage)
    if (set)
      a.setTool(
        nextTool(
          ctx.catalog,
          set,
          ctx.stage.tool !== NO_TOOL ? ctx.stage.tool : toolIn(ctx.catalog, toolsOfContext(ctx), set),
          ctx.toolUsable,
        ),
      )
  },
  when: ctx => toolSetOf(ctx.catalog, ctx.stage) !== null,
})
export { SELECT_BIRD_TOOLS } from "./select-bird"
export { HAND_TOOL, SELECT_TOOL } from "./tools"
