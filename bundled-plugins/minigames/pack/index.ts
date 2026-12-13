// Definition of the game pack: the dialog, opened by [Game pack] on the user panel, to choose a game to play (it takes no arguments)
import { kit } from "../kit"

export const CHOOSE_DIALOG = kit.defineDialogWith<undefined>()({ id: "minigames-choose", title: "choose a game" })

export const PACK_PARTS = { dialogs: [CHOOSE_DIALOG] }

declare module "matomezu/catalog" {
  interface DialogTable {
    "@umaxyon/minigames:minigames-choose": typeof CHOOSE_DIALOG
  }
}
