// ワークルームの会話名の上書き。選択中は書き込まず、保存時にだけ部屋の設定を変える
import { useEffect, useState } from "react"
import { type DialogProps, useMessages, useUserSetting } from "../../../plugin-api/ui"
import { ActionButton, Dialog, useWorkroomActions, useWorkroomRows } from "../../base/ui"
import { kit } from "../kit"
import styles from "./SessionNameDialog.module.css"

export function SessionNameDialog({ args, onClose }: DialogProps<{ workroom: string }>) {
  const t = useMessages(kit)
  const rooms = useWorkroomActions()
  const row = useWorkroomRows().find(r => r.room.id === args.workroom)
  const global = useUserSetting("@matomezu/base:session-rename") !== false
  const [picked, setPicked] = useState<boolean | null | undefined>(undefined)
  const gone = !row
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  if (gone) return null
  const current = row.room.sessionRename ?? null
  const value = picked === undefined ? current : picked
  const save = () => {
    if (value === current || rooms.setSessionRename(row.room.id, value)) onClose()
  }
  return (
    <Dialog title={t("Session name for {name}", { name: row.room.name })} width={420} onClose={onClose}>
      <fieldset className={styles.options}>
        <legend>{t("Overwrite the session name with the current work name")}</legend>
        {([null, true, false] as const).map(option => (
          <label key={String(option)}>
            <input type="radio" name="session-name" checked={value === option} onChange={() => setPicked(option)} />
            {option === null
              ? t("Use global setting ({state})", { state: t(global ? "On" : "Off") })
              : t(option ? "On" : "Off")}
          </label>
        ))}
      </fieldset>
      <div className={styles.buttons}>
        <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
        <ActionButton primary onClick={save}>
          {t("Save")}
        </ActionButton>
      </div>
    </Dialog>
  )
}
