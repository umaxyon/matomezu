// プロジェクト用語集のプラグインの見た目: 用語集のページのビューと、行を書くダイアログと、プロジェクトの設定の切り替えの行と、プロジェクト作成ステッパーの段と、スクリーン「用語提案」と、タイプのアイコンと、
// 用語の道具のアイコンとレイヤーと、用語提案郵便の［開く］と行の印
import { definePluginUi } from "../../plugin-api/ui"
import { PROJECT_GLOSSARY_PLUGIN } from "."
import { ADOPT_ALL_DIALOG, BANNED_DIALOG, RENAME_DIALOG, TERM_DIALOG } from "./dialogs"
import { GLOSSARY_PRESENTATION, PROJECT_GLOSSARY } from "./glossary"
import { TERM_TOOL } from "./term-tool"
import { GlossaryIcon, TERM_TOOL_ICON } from "./type-icon"
import {
  ADOPT_ALL_DIALOG_VIEW,
  BANNED_DIALOG_VIEW,
  GLOSSARY_SETTINGS_ROW,
  GLOSSARY_STORY_MAP_BUTTON,
  GLOSSARY_VIEW,
  GLOSSARY_WELCOME_STEP,
  RENAME_DIALOG_VIEW,
  TERM_DIALOG_VIEW,
  TERM_PROPOSAL_MAIL_ACTIONS,
  TERM_PROPOSAL_MAIL_MARK,
  TERM_PROPOSALS_VIEW,
  TERM_TOOL_LAYER,
} from "./view/ui"

export const PROJECT_GLOSSARY_UI = definePluginUi(PROJECT_GLOSSARY_PLUGIN, {
  pageTypeIcons: { [PROJECT_GLOSSARY.id]: <GlossaryIcon /> },
  presentationViews: { [GLOSSARY_PRESENTATION.id]: GLOSSARY_VIEW },
  dialogViews: {
    [ADOPT_ALL_DIALOG.id]: ADOPT_ALL_DIALOG_VIEW,
    [TERM_DIALOG.id]: TERM_DIALOG_VIEW,
    [RENAME_DIALOG.id]: RENAME_DIALOG_VIEW,
    [BANNED_DIALOG.id]: BANNED_DIALOG_VIEW,
  },
  toolIcons: { [TERM_TOOL.id]: TERM_TOOL_ICON },
  widgets: [
    GLOSSARY_SETTINGS_ROW,
    GLOSSARY_WELCOME_STEP,
    GLOSSARY_STORY_MAP_BUTTON,
    TERM_PROPOSALS_VIEW,
    TERM_TOOL_LAYER,
    TERM_PROPOSAL_MAIL_ACTIONS,
    TERM_PROPOSAL_MAIL_MARK,
  ],
})

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/project-glossary:project-settings-row": typeof GLOSSARY_SETTINGS_ROW
    "@matomezu/project-glossary:welcome-step": typeof GLOSSARY_WELCOME_STEP
    "@matomezu/project-glossary:story-map-button": typeof GLOSSARY_STORY_MAP_BUTTON
    "@matomezu/project-glossary:term-proposals": typeof TERM_PROPOSALS_VIEW
    "@matomezu/project-glossary:term-tool-layer": typeof TERM_TOOL_LAYER
    "@matomezu/project-glossary:term-proposal-mail-actions": typeof TERM_PROPOSAL_MAIL_ACTIONS
    "@matomezu/project-glossary:term-proposal-mail-mark": typeof TERM_PROPOSAL_MAIL_MARK
  }
}
