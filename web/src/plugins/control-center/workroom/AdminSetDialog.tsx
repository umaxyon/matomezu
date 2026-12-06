// 王冠を押したときの確認: 管理者でないワークルームなら、そのワークルームを管理者にするか（今の管理者が在れば、その名前を添える）、
// 管理者のワークルームなら、管理者を置かないようにするか。はいで管理者の印を書き、やめるで閉じる。ワークルームが無くなれば、すぐ閉じる
import { useEffect } from "react"
import type { DialogProps } from "../../../plugin-api/ui"
import { useMessages } from "../../../plugin-api/ui"
import { ActionButton, Dialog, useWorkroomActions, useWorkroomRows } from "../../base/ui"
import { kit } from "../kit"
import styles from "./WorkroomLeaveDialog.module.css"

export function AdminSetDialog({ args, onClose }: DialogProps<{ workroom: string }>) {
  const t = useMessages(kit)
  const rooms = useWorkroomActions()
  const rows = useWorkroomRows()
  const row = rows.find(r => r.room.id === args.workroom)
  const gone = !row
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  if (gone) return null
  const current = rows.find(r => r.admin)
  const title = row.admin
    ? t("Have no administrator?")
    : current === undefined
      ? t("Make {name} the administrator?", { name: row.room.name })
      : t("Make {name} the administrator? (now: {admin})", { name: row.room.name, admin: current.room.name })
  return (
    <Dialog title={title} width={460} onClose={onClose}>
      <div className={styles.buttons}>
        <ActionButton
          primary
          onClick={() => {
            onClose()
            rooms.makeAdmin(row.admin ? "none" : row.room.id)
          }}
        >
          {t("Yes")}
        </ActionButton>
        <ActionButton onClick={onClose}>{t("Don't")}</ActionButton>
      </div>
    </Dialog>
  )
}
