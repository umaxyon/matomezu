// AI に見せるワークルーム（利用者の設定の項目 listed-workrooms）のビュー: ［全部｜5 件］（既定の全部を選べば値を消す）
import { NOT_SET } from "../../../core/def/setting"
import type { LISTED_WORKROOMS } from "../../../core/settings"
import { useMessages } from "../../../ui/i18n"
import type { UserSettingControlProps } from "../../../ui/plugin"
import { Choices, ChoiceText } from "../dialog-host/FormParts"
import { SettingLine } from "../dialog-host/SettingLine"
import { kit } from "../kit"

export function ListedWorkroomsSetting({
  label,
  help,
  value,
  onChange,
  onReset,
}: UserSettingControlProps<(typeof LISTED_WORKROOMS)[number]>) {
  const t = useMessages(kit)
  return (
    <SettingLine label={label} help={help}>
      <Choices
        label={label}
        value={value === NOT_SET ? "all" : value}
        options={[
          { value: "all" as const, label: t("All the workrooms"), icon: <ChoiceText>{t("All workrooms")}</ChoiceText> },
          {
            value: "recent" as const,
            label: t("The 5 workrooms that changed last"),
            icon: <ChoiceText>{t("5 recent workrooms")}</ChoiceText>,
          },
        ]}
        onChange={v => (v === "all" ? onReset() : onChange(v))}
      />
    </SettingLine>
  )
}
