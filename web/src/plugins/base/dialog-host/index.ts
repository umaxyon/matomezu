// ダイアログのコマンド: 開いているダイアログを決める・閉じる（キーの既定は Enter と Escape。複数行のテキストFormの中では Mod+Enter で決める）。ステージを持たないスクリーンから出したダイアログにも効くよう、スクリーンから呼ぶコマンド
import type { NO_CONTENT, Shown } from "../../../core/annotation"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_DIALOG } from "../../../store/dialogs"
import { kit } from "../kit"
import { NOTE_STAND } from "../note"
import type { ShownContext } from "../utils/shown"

export const DIALOG_SUBMIT = kit.defineScreenCommand({
  id: "dialog-submit",
  title: "Confirm dialog",
  run: (_ctx, a) => a.submitDialog(),
  when: ctx => ctx.dialog !== NO_DIALOG,
})

// 文を書きながら決める。伝言のスタンドを開いている間は決めない（送れない伝言の Mod+Enter が、後ろのダイアログを決めないように）
export const DIALOG_SUBMIT_WRITING = kit.defineScreenCommand({
  id: "dialog-submit-writing",
  title: "Confirm dialog",
  run: (_ctx, a) => a.submitDialog(),
  when: ctx => ctx.dialog !== NO_DIALOG && ctx.pluginState(NOTE_STAND) === NO_STATE,
})

export const DIALOG_CLOSE = kit.defineScreenCommand({
  id: "dialog-close",
  shownToVisitors: true,
  title: "Close dialog",
  run: (_ctx, a) => a.closeDialog(),
  when: ctx => ctx.dialog !== NO_DIALOG,
})

export const DIALOG_KEYS = [
  kit.defineKey({ id: "dialog-submit-enter", key: "Enter", command: DIALOG_SUBMIT.id, scope: "dialog" }),
  // 複数行のテキストFormとセレクトForm の Enter はその要素に任せるので、テキストForm の範囲で受ける
  kit.defineKey({
    id: "dialog-submit-writing-mod-enter",
    key: "Mod+Enter",
    command: DIALOG_SUBMIT_WRITING.id,
    scope: "text",
  }),
  kit.defineKey({ id: "dialog-close-escape", key: "Escape", command: DIALOG_CLOSE.id, scope: "dialog" }),
]

declare module "../../../core/catalog" {
  interface DialogExtras<A = undefined> {
    // 物を直すダイアログが、開くときの値 args から返す、直している物の id（ブックの中の物）。開いている間、ダイアログの置き場がその物に編集ロックを掛ける
    edits?(args: A): readonly string[]
    // ダイアログが見せている・直している物（鳥ツールで囲んだ所の鳥レンジ表示対象。kind はレコードなら対象の定義の id）。書かなければ NO_CONTENT
    // ctx は読むだけの文脈（書庫の表と、開いたステージが開いている物。utils/shown.ts の libraryShownOf・newPageShownOf で引く）
    content?(args: A, ctx: ShownContext): Shown | typeof NO_CONTENT
  }
}
