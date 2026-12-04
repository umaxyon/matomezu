// ワークルームのノートのプラグインの見た目: ノートのページのビューと、行を書くダイアログと、タイプのアイコン
import { definePluginUi } from "../../../plugin-api/ui"
import { WORKROOM_NOTE_PLUGIN } from "."
import { NOTE_LINE_DIALOG } from "./dialogs"
import { NOTE_PRESENTATION, WORKROOM_NOTE } from "./note"
import { NoteIcon } from "./type-icon"
import { NOTE_LINE_DIALOG_VIEW, NOTE_VIEW } from "./view/ui"

export const WORKROOM_NOTE_UI = definePluginUi(WORKROOM_NOTE_PLUGIN, {
  pageTypeIcons: { [WORKROOM_NOTE.id]: <NoteIcon /> },
  presentationViews: { [NOTE_PRESENTATION.id]: NOTE_VIEW },
  dialogViews: { [NOTE_LINE_DIALOG.id]: NOTE_LINE_DIALOG_VIEW },
})
