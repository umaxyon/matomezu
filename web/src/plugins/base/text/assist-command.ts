// 入力補助パネルを開くコマンド: 焦点のある入力Form に、引数 assist の補助（スロット text-assists に置いたウィジェットの id）を開く（開いていれば閉じる）。
// 補助を足すプラグインは、このコマンドに引数を付けたキーバインド（範囲 text）を書く
import { z } from "zod"
import { NO_STATE } from "../../../core/def/plugin-state"
import { kit } from "../kit"
import { TEXT_ASSIST_STATE } from "./assist-state"
import { focusedTextTarget, NO_TEXT_TARGET } from "./text-target"

const assistArgs = z.strictObject({ assist: z.string().min(1) })

export const TEXT_ASSIST_OPEN = kit.defineScreenCommand({
  id: "text-assist-open",
  title: "Open input assist panel",
  run: (ctx, a, args: z.infer<typeof assistArgs>) => {
    const target = focusedTextTarget()
    const parsed = assistArgs.safeParse(args)
    if (target === NO_TEXT_TARGET || !parsed.success) return
    const was = ctx.pluginState(TEXT_ASSIST_STATE)
    if (was !== NO_STATE && was.field === target.key && was.assist === parsed.data.assist) {
      a.resetPluginState(TEXT_ASSIST_STATE)
      return
    }
    a.updatePluginState(TEXT_ASSIST_STATE, () => ({ field: target.key, assist: parsed.data.assist }))
  },
  // 焦点に入力Form が無ければ出さない（キーをブラウザに任せる）
  when: () => focusedTextTarget() !== NO_TEXT_TARGET,
  accepts: (_ctx, args) => assistArgs.safeParse(args).success,
})
