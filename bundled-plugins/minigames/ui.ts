// ミニゲームパックの見た目の入口: ゲームごとの見た目（reversi/ui.tsx）を合わせて、定義に結ぶ
import { definePluginUi } from "matomezu/ui"
import { MINIGAMES } from "."
import { REVERSI_UI } from "./reversi/ui"

export default definePluginUi(MINIGAMES, {
  widgets: [...REVERSI_UI.widgets],
  dialogViews: { ...REVERSI_UI.dialogViews },
})
