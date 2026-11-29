// 利用者の設定のフック
import { NO_NAME } from "../../../core/entries"
import { type Settings, userSetting } from "../../../core/settings"
import { useCatalog } from "../../../ui/store-context"
import { useSettings } from "../../../ui/view-hooks"
import { lacksUserName, USER_NAME } from "./user-settings"

// 利用者名（設定カテゴリ「全体」の項目「ユーザー名」の、空でない値。無ければ NO_NAME で、出す側が「あなた」と出す）
export function useUserName(): string | typeof NO_NAME {
  const name = userSetting(useCatalog().core, useSettings().values, USER_NAME.id)
  return typeof name === "string" && name.trim() !== "" ? name.trim() : NO_NAME
}

// 利用者の設定を patch（項目の id → 値。undefined は既定に戻す）のとおりに変えると、ほかのホストとつなぐのに利用者名が空になるか（lacksUserName）を答える関数。
// 利用者の設定を変えるアクションが断るので、ビューは送る前に聞いて止める
export function useLacksUserName(): (patch: Settings) => boolean {
  const catalog = useCatalog().core
  const { values } = useSettings()
  return patch => lacksUserName(catalog, { ...values, ...patch })
}
