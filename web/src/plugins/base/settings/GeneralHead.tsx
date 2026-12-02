// 全体設定の頭の行: 左にアバター、右にユーザー名（コントロールセンターの左上と同じ）と［変える］。見せるだけで、どれを押してもユーザー名とアバターを変えるダイアログを開く。
// コマンド settings-set が押せないときと、アクション settings-set がユーザー名かアバターで使えないとき（コントロールセンターが変えさせない項目）は、灰色で押せない
import { useState } from "react"
import { NO_NAME } from "../../../core/entry-titles"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useAllowed } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { OneLineText } from "../text/OneLineText"
import { AvatarDialog } from "./AvatarDialog"
import { AvatarView } from "./AvatarView"
import { SETTINGS_SET } from "./actions"
import { SETTINGS_SET_COMMAND } from "./commands"
import styles from "./GeneralHead.module.css"
import { useAvatar, useUserName } from "./hooks"
import { AVATAR, USER_NAME } from "./user-settings"

export function GeneralHead() {
  const t = useMessages(kit)
  const name = useUserName()
  const avatar = useAvatar()
  const set = useCommand(SETTINGS_SET_COMMAND.id)
  const allowed = useAllowed(SETTINGS_SET.id, { settings: [USER_NAME.id, AVATAR.id] })
  const enabled = set.enabled && allowed.ok
  const [open, setOpen] = useState(false)
  const show = () => setOpen(true)
  return (
    <>
      <div className={styles.head} data-disabled={!enabled || undefined}>
        <button type="button" className={styles.face} aria-label={t("Avatar")} disabled={!enabled} onClick={show}>
          <AvatarView asset={avatar} size={40} />
        </button>
        <button type="button" className={styles.name} disabled={!enabled} onClick={show}>
          <OneLineText className={styles.nameText} text={name === NO_NAME ? t("You") : name} />
        </button>
        <ActionButton disabled={!enabled} onClick={show}>
          {t("Change")}
        </ActionButton>
      </div>
      {open && <AvatarDialog onClose={() => setOpen(false)} />}
    </>
  )
}
