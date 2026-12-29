// Entry of the reversi views: ties the bookmarks, the watch and the dialogs, and gives the game pack screen (pack/ui.tsx) the views it draws

import { defineBookmarks, defineWidget } from "matomezu/ui"
import { kit } from "../kit"
import { ACCEPT_DIALOG, START_DIALOG } from "."
import { AcceptDialogView } from "./AcceptDialog"
import { ReversiBookmarks } from "./ReversiBookmarks"
import { ReversiWatch } from "./ReversiWatch"
import { StartDialogView } from "./StartDialog"

export { ReversiAreaView } from "./ReversiArea"
export { ReversiFooterView } from "./ReversiFooter"
export { ReversiPictureView } from "./ReversiPicture"
export { useCurrentGame } from "./use-game"

export const REVERSI_BOOKMARKS = defineBookmarks({
  id: kit.name("reversi-bookmarks"),
  place: true,
  view: ReversiBookmarks,
})

export const REVERSI_WATCH = defineWidget({
  id: kit.name("reversi-watch"),
  slots: ["root"],
  place: "root",
  view: ReversiWatch,
})

// Reversi views (the root ui.ts joins them with the other games and ties them)
export const REVERSI_UI = {
  widgets: [REVERSI_BOOKMARKS, REVERSI_WATCH],
  dialogViews: { [START_DIALOG.id]: StartDialogView, [ACCEPT_DIALOG.id]: AcceptDialogView },
}

declare module "matomezu/catalog" {
  interface WidgetTable {
    "@umaxyon/minigames:reversi-bookmarks": typeof REVERSI_BOOKMARKS
    "@umaxyon/minigames:reversi-watch": typeof REVERSI_WATCH
  }
}
