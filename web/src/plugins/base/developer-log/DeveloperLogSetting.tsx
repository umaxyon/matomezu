// 設定「実行ログ」の行: 線で区切り、名前と右の端のスイッチ、その下に説明を出す（何が残るかを、入れる前に読めるように「？」に隠さない）。
// 設定カテゴリを 1 つのプラグインに絞っている間は出さない
import { NO_HELP, type UserSettingControlProps } from "../../../ui/plugin"
import { Switch } from "../dialog-host/FormParts"
import { useCategoryFocus } from "../settings/category-focus"
import styles from "./DeveloperLogSetting.module.css"

export function DeveloperLogSetting({ label, help, value, onChange }: UserSettingControlProps<boolean>) {
  const focus = useCategoryFocus()
  if (focus.value !== null) return null
  return (
    <div className={styles.setting}>
      <span className={styles.name}>{label}</span>
      <Switch label={label} checked={value === true} onChange={onChange} />
      {help !== NO_HELP && <p className={styles.help}>{help}</p>}
    </div>
  )
}
