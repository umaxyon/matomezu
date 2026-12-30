// 用語集のページのビュー（GlossaryView.tsx）と、行を書くダイアログ（RowDialogs.tsx）と、プロジェクトの設定の全般のタブに置く切り替えの行（SettingsRow.tsx）と、ストーリーの地図の帯のボタン（StoryMapButton.tsx）と、プロジェクト作成ステッパーの段「用語集」（WelcomeStep.tsx）と、
// スクリーン「用語提案」（ProposalsScreen.tsx）と、用語の道具のレイヤー（TermToolLayer.tsx）と、用語提案郵便の［開く］（TermProposalMailActions.tsx）と行の印（TermProposalMailMark.tsx）
import type { PresentationViewDef } from "../../../plugin-api/ui"
import { defineWidget } from "../../../plugin-api/ui"
import { defineMailActions, defineMailMark } from "../../base/ui"
import { kit } from "../kit"
import { TERM_PROPOSAL_MAIL } from "../proposal-mail"
import { TERM_PROPOSALS_SCREEN } from "../screen"
import { AdoptAllDialog } from "./AdoptAllDialog"
import { GlossaryView } from "./GlossaryView"
import { ProposalsScreen } from "./ProposalsScreen"
import { BannedDialog, RenameDialog, TermDialog } from "./RowDialogs"
import { SettingsRow } from "./SettingsRow"
import { StoryMapButton } from "./StoryMapButton"
import { TermProposalMailActions } from "./TermProposalMailActions"
import { TermProposalMailMark } from "./TermProposalMailMark"
import { TermToolLayer } from "./TermToolLayer"
import { WelcomeStep } from "./WelcomeStep"

export const GLOSSARY_VIEW = { view: GlossaryView } as const satisfies PresentationViewDef
export const ADOPT_ALL_DIALOG_VIEW = AdoptAllDialog
export const RENAME_DIALOG_VIEW = RenameDialog
export const TERM_DIALOG_VIEW = TermDialog
export const BANNED_DIALOG_VIEW = BannedDialog

// taskboard のスロット project-settings-general（id で名指す）に置く、用語集の On/Off の行
export const GLOSSARY_SETTINGS_ROW = defineWidget({
  id: kit.name("project-settings-row"),
  slots: ["@matomezu/taskboard:project-settings-general"],
  view: SettingsRow,
})

// taskboard のプロジェクト作成ステッパーのスロット（id で名指す）に置く段「用語集」
export const GLOSSARY_WELCOME_STEP = defineWidget({
  id: kit.name("welcome-step"),
  slots: ["@matomezu/taskboard:first-project-steps", "@matomezu/taskboard:new-project-steps"],
  title: kit.message("Step: Glossary"),
  view: WelcomeStep,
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

// 用語の道具の間、ブックの中身と道具を使うスクリーンの上で、用語に点線を引き、押すのを受ける（base のスロット。id で名指す）
export const TERM_TOOL_LAYER = defineWidget({
  id: kit.name("term-tool-layer"),
  slots: ["@matomezu/base:book-layers", "@matomezu/base:screen-layers"],
  view: TermToolLayer,
})

// 用語提案郵便の、郵便箱の画面で選んだ郵便の下の行（base のスロット mail-actions）
export const TERM_PROPOSAL_MAIL_ACTIONS = defineMailActions({
  id: kit.name("term-proposal-mail-actions"),
  mail: TERM_PROPOSAL_MAIL.id,
  view: TermProposalMailActions,
})

// 用語提案郵便の、受信トレイの行の印（base のスロット mail-mark）
export const TERM_PROPOSAL_MAIL_MARK = defineMailMark({
  id: kit.name("term-proposal-mail-mark"),
  mail: TERM_PROPOSAL_MAIL.id,
  view: TermProposalMailMark,
})
