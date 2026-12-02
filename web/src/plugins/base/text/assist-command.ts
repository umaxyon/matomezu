// 入力補助パネルを開くコマンド: 焦点のある入力Form に、引数 assist の補助（スロット text-assists に置いたウィジェットの id）を開く（開いていれば閉じる）。
// 補助を足すプラグインは、このコマンドにキーを結ばず、textAssistCommand で自分のコマンドを作ってキーを結ぶ（キーの設定画面の行が補助ごとの名前になる）
import { z } from "zod"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { CommandActions, CommandContext } from "../../../store/commands/def"
import { kit } from "../kit"
import { TEXT_ASSIST_STATE } from "./assist-state"
import { focusedTextTarget, NO_TEXT_TARGET } from "./text-target"

const assistArgs = z.strictObject({ assist: z.string().min(1) })

// 焦点に入力Form が無ければ出さない（キーをブラウザに任せる）
const inTextField = () => focusedTextTarget() !== NO_TEXT_TARGET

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
  when: inTextField,
  accepts: (_ctx, args) => assistArgs.safeParse(args).success,
})

// 入力補助パネル assist を開け閉めするコマンドの中身（when と run）。補助を足すプラグインが、自分のコマンドの定義に重ねる:
// kit.defineScreenCommand({ id: "emoji-panel-open", title: "Open emoji panel", ...textAssistCommand(EMOJI_PANEL) })
export function textAssistCommand(assist: string): {
  when: (ctx: CommandContext) => boolean
  run: (ctx: CommandContext, a: CommandActions) => void
} {
  return {
    when: inTextField,
    run: (_ctx, a) => {
      a.command(TEXT_ASSIST_OPEN.id, { assist })
    },
  }
}
