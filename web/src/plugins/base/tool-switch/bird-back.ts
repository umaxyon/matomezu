// 鳥から戻る: 鳥の道具にする前の道具を、道具の組ごとに覚え（呼ばれた所のスクリーンごと。ステージなら、それを並べているブックスクリーン）、
// コマンド bird-back でその道具に戻す（覚えた道具が組に無いか使えなければ、鳥の次の使える道具）。道具を替えるコマンド（tool-set・tool-next）が setToolKeeping で覚える

import type { ToolId } from "../../../core/catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import { hasTool, NO_TOOL, NO_TOOL_SET, nextTool } from "../../../core/tools"
import type { CommandActions, ScreenCommandContext } from "../../../store/commands/def"
import { kit } from "../kit"
import { BIRD_TOOL } from "../note"

// 道具の組の id → 鳥の道具にする前の道具
export const TOOL_BEFORE_BIRD = kit.definePluginStateOf<Readonly<Record<string, string>>>()({
  id: "tool-before-bird",
  scope: "screen",
})

// 呼ばれた所の道具を tool にする（今の道具から鳥の道具にするなら、今の道具を覚える）
export function setToolKeeping(ctx: ScreenCommandContext, a: CommandActions, tool: ToolId): void {
  const set = ctx.toolSet
  if (tool === BIRD_TOOL.id && set !== NO_TOOL_SET && ctx.tool !== NO_TOOL && ctx.tool !== BIRD_TOOL.id) {
    const before = ctx.tool
    a.updatePluginState(TOOL_BEFORE_BIRD, was => ({ ...(was === NO_STATE ? {} : was), [set]: before }))
  }
  a.setTool(tool)
}

// 呼ばれた所の今の道具が鳥か
export const onBird = (ctx: ScreenCommandContext): boolean => ctx.tool === BIRD_TOOL.id

// 鳥にする前の道具に戻す
export function backFromBird(ctx: ScreenCommandContext, a: CommandActions): void {
  if (ctx.toolSet === NO_TOOL_SET) return
  const was = ctx.pluginState(TOOL_BEFORE_BIRD)
  const before = was === NO_STATE ? undefined : was[ctx.toolSet]
  a.setTool(
    before !== undefined &&
      before !== BIRD_TOOL.id &&
      hasTool(ctx.catalog, ctx.toolSet, before) &&
      ctx.toolUsable(before)
      ? (before as ToolId)
      : nextTool(ctx.catalog, ctx.toolSet, BIRD_TOOL.id, ctx.toolUsable),
  )
}

export const BIRD_BACK = kit.defineScreenCommand({
  id: "bird-back",
  shownToVisitors: true,
  title: "Back from bird tool",
  run: backFromBird,
  when: onBird,
})
