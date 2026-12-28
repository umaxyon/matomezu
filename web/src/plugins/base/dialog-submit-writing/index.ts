// 複数行のテキストFormの中で文を書きながら、開いているダイアログを決めるコマンドと、そのキー（既定は Mod+Enter）。
// ダイアログと伝言のスタンドの両方を見るので、dialog-host（機能のフォルダを読まない）と分けて置く
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_DIALOG } from "../../../store/dialogs"
import { kit } from "../kit"
import { NOTE_STAND } from "../note"

// 伝言のスタンドを開いている間は決めない（送れない伝言の Mod+Enter が、後ろのダイアログを決めないように）
export const DIALOG_SUBMIT_WRITING = kit.defineScreenCommand({
  id: "dialog-submit-writing",
  title: "Confirm dialog",
  run: (_ctx, a) => a.submitDialog(),
  when: ctx => ctx.dialog !== NO_DIALOG && ctx.pluginState(NOTE_STAND) === NO_STATE,
})

export const DIALOG_SUBMIT_WRITING_KEYS = [
  // 複数行のテキストFormとセレクトForm の Enter はその要素に任せるので、テキストForm の範囲で受ける
  kit.defineKey({
    id: "dialog-submit-writing-mod-enter",
    key: "Mod+Enter",
    command: DIALOG_SUBMIT_WRITING.id,
    scope: "text",
  }),
]
