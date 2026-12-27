// ノートの字数の上限の項目のビュー
import { type UserSettingControlProps, useMessages } from "../../../plugin-api/ui"
import { NumberSettingControl } from "../../base/ui"
import { kit } from "./kit"

export function NoteLimitSetting(props: UserSettingControlProps<number>) {
  const t = useMessages(kit)
  return <NumberSettingControl {...props} unit={t("characters")} />
}
