// バインダ背景を敷くかの設定の項目を選ぶ部品（設定のダイアログ）
import { useMessages } from "../../../ui/i18n"
import type { SettingControlProps } from "../../../ui/plugin"
import { ChoiceSetting } from "../dialog-host/ChoiceSetting"
import { ChoiceText } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { BINDER_BACKGROUND_LAID, type BinderBackgroundLaid } from "./binder-background"

function BinderBackgroundSetting(props: SettingControlProps<BinderBackgroundLaid>) {
  const t = useMessages(kit)
  const options = [
    { value: "laid" as const, label: t("Lay"), icon: <ChoiceText>{t("Lay")}</ChoiceText> },
    { value: "not-laid" as const, label: t("Do not lay"), icon: <ChoiceText>{t("Do not lay")}</ChoiceText> },
  ]
  return <ChoiceSetting {...props} options={options} />
}

export const STAGE_SETTING_VIEWS = {
  [BINDER_BACKGROUND_LAID.id]: { control: BinderBackgroundSetting },
}
