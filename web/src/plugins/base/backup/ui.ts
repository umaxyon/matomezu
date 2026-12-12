// バックアップのウィジェット: 設定カテゴリ「データベース」（使っている DB と、そのバックアップ。id は前の「バックアップ」のまま: 画面区画の名前でデータに残る）
import { kit } from "../kit"
import { defineSettingsCategory } from "../settings/categories"
import { DatabaseCategory } from "./DatabaseCategory"

export const DATABASE_CATEGORY = defineSettingsCategory({
  id: kit.name("settings-backup"),
  title: kit.message("Database"),
  view: DatabaseCategory,
})
