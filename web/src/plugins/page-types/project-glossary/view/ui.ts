// 用語集のページのビュー（GlossaryView.tsx）と、行を書くダイアログ（RowDialogs.tsx）と、プロジェクトの設定の全般のタブに置く切り替えの行（SettingsRow.tsx）
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { defineWidget } from "../../../../plugin-api/ui"
import { kit } from "../kit"
import { GlossaryView } from "./GlossaryView"
import { BannedDialog, TermDialog } from "./RowDialogs"
import { SettingsRow } from "./SettingsRow"

export const GLOSSARY_VIEW = { view: GlossaryView } as const satisfies PresentationViewDef
export const TERM_DIALOG_VIEW = TermDialog
export const BANNED_DIALOG_VIEW = BannedDialog

// taskboard のスロット project-settings-general（id で名指す）に置く、用語集の On/Off の行
export const GLOSSARY_SETTINGS_ROW = defineWidget({
  id: kit.name("project-settings-row"),
  slots: ["@matomezu/taskboard:project-settings-general"],
  view: SettingsRow,
})
