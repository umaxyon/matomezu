// 右プレスメニュー: ポインタのすぐ近くに道具のアイコンを並べて出し、押した道具にする（右ボタンの長押しか Space で開く）。
// 道具を替えるコマンドと、開くコマンド（キーの既定は、ステージの範囲と、ステージを並べないスクリーンの範囲の Space）と、閉じるコマンド（キーの既定は、右プレスメニューが開いている間の範囲 picker の Escape と Space。
// Space で開いた右プレスメニューは、もう一度 Space で閉じる）。どれもスクリーンから呼ぶコマンドで、呼ばれた所（ステージか、ステージを並べないスクリーン）の道具の組に向ける（道具を並べない所では、右プレスボタンだけを出す）

import type { ToolId } from "../../../core/catalog"
import { NO_TOOL_SET } from "../../../core/tools"
import { pickerOpenableOf, pickerOpenOf } from "../../../store/commands/def"
import { kit } from "../kit"
import { setToolKeeping } from "../tool-switch/bird-back"

export const TOOL_SET = kit.defineScreenCommand({
  id: "tool-set",
  shownToVisitors: true,
  title: "Set tool",
  run: (ctx, a, tool: ToolId) => {
    if (ctx.toolUsable(tool)) setToolKeeping(ctx, a, tool)
  },
  when: ctx => ctx.toolSet !== NO_TOOL_SET,
})

// 開く所は画面が決める（最後のポインタの位置。ステージの外なら真ん中）。道具の組を使う所と、右プレスボタンのどれかが出ている所で出す
export const TOOL_PICKER = kit.defineScreenCommand({
  id: "tool-picker",
  shownToVisitors: true,
  title: "Right-press menu",
  run: (_ctx, a) => a.openPicker(null),
  when: ctx => pickerOpenableOf(ctx),
})

export const TOOL_PICKER_CLOSE = kit.defineScreenCommand({
  id: "tool-picker-close",
  shownToVisitors: true,
  title: "Close right-press menu",
  run: (_ctx, a) => a.closePicker(),
  when: ctx => pickerOpenOf(ctx),
})

export const TOOL_PICKER_KEYS = [
  kit.defineKey({ id: "tool-picker-space", key: "Space", command: TOOL_PICKER.id, scope: "stage" }),
  kit.defineKey({ id: "tool-picker-screen-space", key: "Space", command: TOOL_PICKER.id, scope: "screen" }),
  kit.defineKey({ id: "tool-picker-close-escape", key: "Escape", command: TOOL_PICKER_CLOSE.id, scope: "picker" }),
  kit.defineKey({ id: "tool-picker-close-space", key: "Space", command: TOOL_PICKER_CLOSE.id, scope: "picker" }),
]
export { HELD_PICKER } from "./held"
export { TOOL_PICKER_HOLD } from "./hold"
