// Entry of the minigame pack's views: joins the game pack entry (pack/ui.tsx) and each game's views (reversi/ui.tsx, mines/ui.tsx), and ties them to the definitions
import { definePluginUi } from "matomezu/ui"
import { MINIGAMES } from "."
import { MINES_UI } from "./mines/ui"
import { PACK_UI } from "./pack/ui"
import { REVERSI_UI } from "./reversi/ui"

export default definePluginUi(MINIGAMES, {
  widgets: [...PACK_UI.widgets, ...REVERSI_UI.widgets, ...MINES_UI.widgets],
  dialogViews: { ...PACK_UI.dialogViews, ...REVERSI_UI.dialogViews },
})
