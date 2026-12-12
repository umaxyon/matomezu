// バックアップのウィジェット: 設定カテゴリ「バックアップ」
import { kit } from "../kit"
import { defineSettingsCategory } from "../settings/categories"
import { BackupCategory } from "./BackupCategory"

export { useTakeBackup } from "./hooks"

export const BACKUP_CATEGORY = defineSettingsCategory({
  id: kit.name("settings-backup"),
  title: kit.message("Backups"),
  view: BackupCategory,
})
