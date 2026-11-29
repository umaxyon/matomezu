// 利用者名の項目のビュー: 空なら「あなた」を薄く出す。ほかのホストとつなぐ間に空にしようとしたら、知らせて止める（入れた文字は消え、保存してある名前に戻る）
import { useMessages } from "../../../ui/i18n"
import type { UserSettingControlProps } from "../../../ui/plugin"
import { kit } from "../kit"
import { useUserNameGuard } from "./hooks"
import { TextSettingControl } from "./UserSettings"
import { USER_NAME } from "./user-settings"

export function UserNameSetting(props: UserSettingControlProps<string>) {
  const t = useMessages(kit)
  const { guard, notice } = useUserNameGuard()
  const onReset = () => guard({ [USER_NAME.id]: undefined }, props.onReset)
  return (
    <>
      <TextSettingControl {...props} onReset={onReset} placeholder={t("You")} />
      {notice}
    </>
  )
}
