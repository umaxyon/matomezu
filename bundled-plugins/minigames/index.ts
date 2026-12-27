// Minigame pack: puts the games played in the content area into one add-on plugin (it reads only matomezu, the same entry as outside authors).
// Each game folder (reversi/, mines/, klondike/) and the entry game pack (pack/) hold their definitions; this file joins them.
import { definePlugin } from "matomezu"
import { kit } from "./kit"
import { KLONDIKE_PARTS } from "./klondike"
import { MINES_PARTS } from "./mines"
import { PACK_PARTS } from "./pack"
import { REVERSI_PARTS } from "./reversi"

export const MINIGAMES = definePlugin(
  kit.plugin({
    subjects: [...REVERSI_PARTS.subjects, ...MINES_PARTS.subjects, ...KLONDIKE_PARTS.subjects],
    actions: [...REVERSI_PARTS.actions, ...MINES_PARTS.actions, ...KLONDIKE_PARTS.actions],
    dialogs: [...REVERSI_PARTS.dialogs, ...MINES_PARTS.dialogs, ...PACK_PARTS.dialogs],
    pluginStates: [...REVERSI_PARTS.pluginStates],
  }),
)

export default MINIGAMES

declare module "matomezu/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
