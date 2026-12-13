// ゲームパックの定義: 利用者パネルの［ゲームパック］が開く、遊ぶゲームを選ぶダイアログ（引数を取らない）
import { kit } from "../kit"

export const CHOOSE_DIALOG = kit.defineDialogWith<undefined>()({ id: "minigames-choose", title: "choose a game" })

export const PACK_PARTS = { dialogs: [CHOOSE_DIALOG] }

declare module "matomezu/catalog" {
  interface DialogTable {
    "@umaxyon/minigames:minigames-choose": typeof CHOOSE_DIALOG
  }
}
