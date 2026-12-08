// プロジェクト用語集のプラグインの見た目: 用語集のページのビューと、行を書くダイアログと、プロジェクトの設定の切り替えの行と、スクリーン「用語提案」と、タイプのアイコン
import { definePluginUi } from "../../../plugin-api/ui"
import { PROJECT_GLOSSARY_PLUGIN } from "."
import { ADOPT_ALL_DIALOG, BANNED_DIALOG, TERM_DIALOG } from "./dialogs"
import { GLOSSARY_PRESENTATION, PROJECT_GLOSSARY } from "./glossary"
import { GlossaryIcon } from "./type-icon"
import {
  ADOPT_ALL_DIALOG_VIEW,
  BANNED_DIALOG_VIEW,
  GLOSSARY_SETTINGS_ROW,
  GLOSSARY_STORY_MAP_BUTTON,
  GLOSSARY_VIEW,
  TERM_DIALOG_VIEW,
  TERM_PROPOSALS_VIEW,
} from "./view/ui"

export const PROJECT_GLOSSARY_UI = definePluginUi(PROJECT_GLOSSARY_PLUGIN, {
  pageTypeIcons: { [PROJECT_GLOSSARY.id]: <GlossaryIcon /> },
  presentationViews: { [GLOSSARY_PRESENTATION.id]: GLOSSARY_VIEW },
  dialogViews: {
    [ADOPT_ALL_DIALOG.id]: ADOPT_ALL_DIALOG_VIEW,
    [TERM_DIALOG.id]: TERM_DIALOG_VIEW,
    [BANNED_DIALOG.id]: BANNED_DIALOG_VIEW,
  },
  widgets: [GLOSSARY_SETTINGS_ROW, GLOSSARY_STORY_MAP_BUTTON, TERM_PROPOSALS_VIEW],
})

declare module "../../../core/catalog" {
  interface WidgetTable {
    "@matomezu/project-glossary:project-settings-row": typeof GLOSSARY_SETTINGS_ROW
    "@matomezu/project-glossary:story-map-button": typeof GLOSSARY_STORY_MAP_BUTTON
    "@matomezu/project-glossary:term-proposals": typeof TERM_PROPOSALS_VIEW
  }
}
