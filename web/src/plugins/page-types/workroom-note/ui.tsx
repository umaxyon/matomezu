// ワークルームのノートのプラグインの見た目: ノートのページのビューと、行を書くダイアログと、タイプのアイコンと、
// 設定カテゴリ「ワークルームのノート」（ノートの字数の上限。数のあとに単位の「字」）
import { definePluginUi, type UserSettingControlProps, useMessages } from "../../../plugin-api/ui"
import { defineSettingsCategory, NumberSettingControl } from "../../base/ui"
import { WORKROOM_NOTE_PLUGIN } from "."
import { NOTE_LINE_DIALOG } from "./dialogs"
import { kit } from "./kit"
import { NOTE_PRESENTATION, WORKROOM_NOTE } from "./note"
import { ADMIN_NOTE_LIMIT, OPERATIONS_NOTE_LIMIT, PROJECT_ADMIN_NOTE_LIMIT, WORKROOM_NOTE_LIMIT } from "./settings"
import { NoteIcon } from "./type-icon"
import { NOTE_LINE_DIALOG_VIEW, NOTE_VIEW } from "./view/ui"

const LIMITS = [WORKROOM_NOTE_LIMIT, OPERATIONS_NOTE_LIMIT, ADMIN_NOTE_LIMIT, PROJECT_ADMIN_NOTE_LIMIT]

const NOTES_SETTINGS_CATEGORY = defineSettingsCategory({
  id: kit.name("settings"),
  title: kit.message("Workroom notebooks"),
  settings: LIMITS.map(s => s.id),
})

// ノートの字数の上限の項目のビュー
function NoteLimitSetting(props: UserSettingControlProps<number>) {
  const t = useMessages(kit)
  return <NumberSettingControl {...props} unit={t("characters")} />
}

export const WORKROOM_NOTE_UI = definePluginUi(WORKROOM_NOTE_PLUGIN, {
  pageTypeIcons: { [WORKROOM_NOTE.id]: <NoteIcon /> },
  presentationViews: { [NOTE_PRESENTATION.id]: NOTE_VIEW },
  dialogViews: { [NOTE_LINE_DIALOG.id]: NOTE_LINE_DIALOG_VIEW },
  userSettingViews: Object.fromEntries(LIMITS.map(s => [s.id, { control: NoteLimitSetting }])),
  widgets: [NOTES_SETTINGS_CATEGORY],
})

declare module "../../../core/catalog" {
  interface WidgetTable {
    "@matomezu/workroom-note:settings": typeof NOTES_SETTINGS_CATEGORY
  }
}
