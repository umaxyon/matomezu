// シーケンス図の設定の項目（番号を振るか・2 枚目からも名前の箱を描くか）のコンポーネント: スイッチ 1 つ。既定の値に戻すと、ページに書いた値を消す
import type { SettingControlProps } from "../../../plugin-api/ui"
import { settingOr } from "../../base"
import { SettingLine, Switch } from "../../base/ui"

export function SwitchSetting({ label, help, value, inherited, onChange, onReset }: SettingControlProps<boolean>) {
  const fallback = settingOr(inherited, false)
  return (
    <SettingLine label={label} help={help}>
      <Switch
        label={label}
        checked={settingOr(value, fallback)}
        onChange={on => (on === fallback ? onReset() : onChange(on))}
      />
    </SettingLine>
  )
}
