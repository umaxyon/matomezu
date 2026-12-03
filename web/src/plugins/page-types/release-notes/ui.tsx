// リリースノートのプラグインの見た目: リリースノートのページのビューと、タイプのアイコン
import { definePluginUi } from "../../../plugin-api/ui"
import { RELEASE_NOTES_PLUGIN } from "."
import { RELEASE_NOTES, RELEASE_NOTES_PRESENTATION } from "./release-notes"
import { ReleaseNotesIcon } from "./type-icon"
import { RELEASE_NOTES_VIEW } from "./view/ui"

export const RELEASE_NOTES_UI = definePluginUi(RELEASE_NOTES_PLUGIN, {
  pageTypeIcons: { [RELEASE_NOTES.id]: <ReleaseNotesIcon /> },
  presentationViews: { [RELEASE_NOTES_PRESENTATION.id]: RELEASE_NOTES_VIEW },
})
