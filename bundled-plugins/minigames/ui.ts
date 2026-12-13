// ミニゲームパックの見た目の入口: ゲームパックの入口（pack/ui.tsx）とゲームごとの見た目（reversi/ui.tsx・mines/ui.tsx）を合わせて、定義に結ぶ
import { definePluginUi } from "matomezu/ui"
import { MINIGAMES } from "."
import { MINES_UI } from "./mines/ui"
import { PACK_UI } from "./pack/ui"
import { REVERSI_UI } from "./reversi/ui"

export default definePluginUi(MINIGAMES, {
  widgets: [...PACK_UI.widgets, ...REVERSI_UI.widgets, ...MINES_UI.widgets],
  dialogViews: { ...PACK_UI.dialogViews, ...REVERSI_UI.dialogViews },
})
