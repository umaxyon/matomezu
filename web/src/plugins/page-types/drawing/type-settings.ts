// 紙の右クリックのメニューの「図面設定…」: 開いている図面のページを、base のタイプの設定のダイアログで開く
import { typeSettingsCommand } from "../../base"
import { DRAWING } from "./drawing"
import { kit } from "./kit"

export const DRAWING_SETTINGS = kit.defineCommand({
  id: "drawing-settings",
  title: "Drawing settings…",
  ...typeSettingsCommand(DRAWING.id),
})
