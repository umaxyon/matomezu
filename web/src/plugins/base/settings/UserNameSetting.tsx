// 利用者名の項目のビュー: 空なら「あなた」を薄く出す。ほかのホストとつなぐ間に空にしようとしたら、知らせて止める（入れた文字は消え、保存してある名前に戻る）
import { useState } from "react"
import { useMessages } from "../../../ui/i18n"
import type { UserSettingControlProps } from "../../../ui/plugin"
import { Notice } from "../dialog-host/Confirm"
import { kit } from "../kit"
import { useLacksUserName } from "./hooks"
import { TextSettingControl } from "./UserSettings"
import { USER_NAME } from "./user-settings"

export function UserNameSetting(props: UserSettingControlProps<string>) {
  const t = useMessages(kit)
  const lacks = useLacksUserName()
  const [told, setTold] = useState(false)
  const onReset = () => (lacks({ [USER_NAME.id]: undefined }) ? setTold(true) : props.onReset())
  return (
    <>
      <TextSettingControl {...props} onReset={onReset} placeholder={t("You")} />
      {told ? <Notice message={t("Enter a user name")} close={t("Close")} onClose={() => setTold(false)} /> : null}
    </>
  )
}
