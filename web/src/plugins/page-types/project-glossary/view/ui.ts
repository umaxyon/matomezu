// 用語集のページのビュー（GlossaryView.tsx）と、行を書くダイアログ（RowDialogs.tsx）と、プロジェクトの設定の全般のタブに置く切り替えの行（SettingsRow.tsx）と、ストーリーの地図の帯のボタン（StoryMapButton.tsx）と、スクリーン「用語提案」（ProposalsScreen.tsx）
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { defineWidget } from "../../../../plugin-api/ui"
import { kit } from "../kit"
import { TERM_PROPOSALS_SCREEN } from "../screen"
import { AdoptAllDialog } from "./AdoptAllDialog"
import { GlossaryView } from "./GlossaryView"
import { ProposalsScreen } from "./ProposalsScreen"
import { BannedDialog, TermDialog } from "./RowDialogs"
import { SettingsRow } from "./SettingsRow"
import { StoryMapButton } from "./StoryMapButton"

export const GLOSSARY_VIEW = { view: GlossaryView } as const satisfies PresentationViewDef
export const ADOPT_ALL_DIALOG_VIEW = AdoptAllDialog
export const TERM_DIALOG_VIEW = TermDialog
export const BANNED_DIALOG_VIEW = BannedDialog

// taskboard のスロット project-settings-general（id で名指す）に置く、用語集の On/Off の行
export const GLOSSARY_SETTINGS_ROW = defineWidget({
  id: kit.name("project-settings-row"),
  slots: ["@matomezu/taskboard:project-settings-general"],
  view: SettingsRow,
})

// taskboard のスロット story-map-footer（id で名指す）に置く、用語集を開くボタン
export const GLOSSARY_STORY_MAP_BUTTON = defineWidget({
  id: kit.name("story-map-button"),
  slots: ["@matomezu/taskboard:story-map-footer"],
  view: StoryMapButton,
})

export const TERM_PROPOSALS_VIEW = defineWidget({
  id: kit.name("term-proposals"),
  slots: [TERM_PROPOSALS_SCREEN.id],
  view: ProposalsScreen,
})
