// 簡略表示かフル表示かの設定のコンポーネント（設定の項目 display のビュー）: フルか簡略を選ぶ（base の ChoiceSetting）
import { type SettingControlProps, useMessages } from "../../../plugin-api/ui"
import { ChoiceSetting, ChoiceText } from "../../base/ui"
import { kit } from "./kit"
import type { Display } from "./model"

export function DisplaySetting(props: SettingControlProps<Display>) {
  const t = useMessages(kit)
  const options = [
    { value: "full" as const, label: t("Full"), icon: <ChoiceText>{t("Full")}</ChoiceText> },
    { value: "brief" as const, label: t("Brief"), icon: <ChoiceText>{t("Brief")}</ChoiceText> },
  ]
  return <ChoiceSetting {...props} options={options} />
}
