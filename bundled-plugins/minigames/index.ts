// ミニゲームパック: コンテンツエリアで遊ぶゲームを 1 つの追加プラグインにまとめる（外の作り手と同じ口 matomezu だけを読む）。
// ゲームごとのフォルダ（reversi/）が定義を持ち、ここで合わせる
import { definePlugin } from "matomezu"
import { kit } from "./kit"
import { REVERSI_PARTS } from "./reversi"

export const MINIGAMES = definePlugin(
  kit.plugin({
    subjects: [...REVERSI_PARTS.subjects],
    actions: [...REVERSI_PARTS.actions],
    dialogs: [...REVERSI_PARTS.dialogs],
  }),
)

export default MINIGAMES

declare module "matomezu/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
