// プロジェクト設定のダイアログの定義（渡す値は、直すプロジェクトの id）と、ダイアログが開くスロットの名前（taskboard の ui で、core/catalog.ts の SlotTable に書き足す）

import { kit } from "../kit"
import { PROJECT } from "../project/project"

export const PROJECT_SETTINGS_DIALOG = kit.defineDialogWith<{ project: string }>()({
  id: "project-settings",
  title: "Project settings",
  content: a => ({ kind: PROJECT.id, id: a.project }),
})

// 全般のタブの末尾に、ほかのプラグインがそのプロジェクトの行を足すスロット。直すプロジェクトの id を受け取る。
// 置いた行は自分ですぐ書き、ダイアログの保存・キャンセルには入らない
export const PROJECT_SETTINGS_GENERAL = kit.name("project-settings-general")
