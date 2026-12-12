// バックアップのウィジェット: 設定カテゴリ「データベース」（使っている データベースと、そのバックアップ。id（settings-backup）は画面区画の名前としてデータに残るので変えない）
import { kit } from "../kit"
import { defineSettingsCategory } from "../settings/categories"
import { DatabaseCategory } from "./DatabaseCategory"

export { useTakeBackup } from "./hooks"

export const DATABASE_CATEGORY = defineSettingsCategory({
  id: kit.name("settings-backup"),
  title: kit.message("Database"),
  view: DatabaseCategory,
})
