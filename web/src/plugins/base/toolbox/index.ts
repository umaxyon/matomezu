// ステージの範囲の Escape（stage-cancel）: 置こうとしているアイテムを取り消す。何も置こうとしていない背景編集モードの間は、モードを終える。
// どちらでもなく鳥ツールなら、鳥から戻る（tool-switch/bird-back.ts）
import { editingBackground, NO_PLACING } from "../../../core/stage"
import type { CommandActions, CommandContext } from "../../../store/commands/def"
import { kit } from "../kit"
import { backFromBird, onBird } from "../tool-switch/bird-back"

const cancels = (ctx: CommandContext) => ctx.stage.placing !== NO_PLACING || editingBackground(ctx.stage)
const cancel = (ctx: CommandContext, a: CommandActions) =>
  ctx.stage.placing !== NO_PLACING ? a.stopPlacing() : a.endBackground()

export const STAGE_CANCEL = kit.defineCommand({
  id: "stage-cancel",
  shownToVisitors: true,
  title: "Cancel placing, end background editing, back from bird tool",
  run: (ctx, a) => (cancels(ctx) ? cancel(ctx, a) : backFromBird(ctx, a)),
  when: ctx => cancels(ctx) || onBird(ctx),
})

export const TOOLBOX_KEYS = [
  kit.defineKey({ id: "stage-cancel-escape", key: "Escape", command: STAGE_CANCEL.id, scope: "stage" }),
]

export { PLACES_ON_RELEASE } from "./release"

import type {} from "./toolbox"
