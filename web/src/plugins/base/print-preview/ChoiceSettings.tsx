// 印刷プレビューの設定の項目のうち、選ぶ物のビュー（流す向き・並べる順・背景を刷るか）
import { useMessages } from "../../../ui/i18n"
import type { SettingControlProps } from "../../../ui/plugin"
import { ChoiceSetting } from "../dialog-host/ChoiceSetting"
import { ChoiceText } from "../dialog-host/FormParts"
import { kit } from "../kit"
import type { BackgroundPrint, SheetFlow, SheetOrder } from "./settings"

export function FlowSetting(props: SettingControlProps<SheetFlow>) {
  const t = useMessages(kit)
  const options = [
    { value: "column" as const, label: t("Vertical"), icon: <ChoiceText>{t("Vertical")}</ChoiceText> },
    { value: "row" as const, label: t("Horizontal"), icon: <ChoiceText>{t("Horizontal")}</ChoiceText> },
  ]
  return <ChoiceSetting {...props} options={options} />
}

export function OrderSetting(props: SettingControlProps<SheetOrder>) {
  const t = useMessages(kit)
  const options = [
    { value: "across" as const, label: t("Across first"), icon: <ChoiceText>{t("Across first")}</ChoiceText> },
    { value: "down" as const, label: t("Down first"), icon: <ChoiceText>{t("Down first")}</ChoiceText> },
  ]
  return <ChoiceSetting {...props} options={options} />
}

export function BackgroundPrintSetting(props: SettingControlProps<BackgroundPrint>) {
  const t = useMessages(kit)
  const options = [
    {
      value: "auto" as const,
      label: t("Background if filled"),
      icon: <ChoiceText>{t("Background if filled")}</ChoiceText>,
    },
    {
      value: "always" as const,
      label: t("Background always"),
      icon: <ChoiceText>{t("Background always")}</ChoiceText>,
    },
    { value: "never" as const, label: t("Background never"), icon: <ChoiceText>{t("Background never")}</ChoiceText> },
  ]
  return <ChoiceSetting {...props} options={options} />
}
