// 道具の切り替え: そのステージの道具を、道具の組の回す順（core/def/tool.ts の ToolSetDef）で次の使える道具へ替えるコマンド。紙のあるステージだけに出す
import { NO_PAPER, paperOf } from "../../../core/stage"
import { NO_TOOL, nextTool, toolIn, toolSetOf } from "../../../core/tools"
import { workspaceOf } from "../../../store/commands/def"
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
          ctx.stage.tool !== NO_TOOL ? ctx.stage.tool : toolIn(ctx.catalog, workspaceOf(ctx).tools, set),
          ctx.toolUsable,
        ),
      )
  },
  when: ctx => paperOf(ctx.stage) !== NO_PAPER && toolSetOf(ctx.catalog, ctx.stage) !== null,
})
export { HAND_TOOL, SELECT_TOOL } from "./tools"
