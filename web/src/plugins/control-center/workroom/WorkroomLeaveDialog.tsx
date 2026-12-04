// 退室の確認: 退室するワークルーム（鳥と名前）と、キャンセル・「部屋を出る」（空室になる）・「部屋を削除する」（行が消える）。
// 空室なら削除の確認になり、キャンセル・「部屋を削除する」だけを出す。ワークルームが無くなっていれば、すぐ閉じる
import { useEffect } from "react"
import type { DialogProps } from "../../../plugin-api/ui"
import { useMessages } from "../../../plugin-api/ui"
import { NO_OCCUPANT } from "../../base"
import { ActionButton, Dialog, EmojiText, useOwnBookContents, useWorkroomActions, useWorkroomRows } from "../../base/ui"
import { kit } from "../kit"
import { Bird } from "../participants/Bird"
import styles from "./WorkroomLeaveDialog.module.css"

export function WorkroomLeaveDialog({ args, onClose }: DialogProps<{ workroom: string }>) {
  const t = useMessages(kit)
  const row = useWorkroomRows().find(r => r.room.id === args.workroom)
  const rooms = useWorkroomActions()
  const occupant = row && row.participant !== NO_OCCUPANT ? row.participant.id : undefined
  // ワークルームを消すと、ワークルーム自身のワーカーブックが完全に消える
  const removed = useOwnBookContents(args.workroom)
  const gone = !row
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  if (gone) return null
  const done = (ok: boolean) => {
    if (ok) onClose()
  }
  return (
    <Dialog title={occupant === undefined ? t("Delete the room") : t("Leave")} width={440} onClose={onClose}>
      <p className={styles.text}>
        <span className={styles.room}>
          <Bird row={row} />
          <EmojiText text={row.room.name} />
        </span>
        {occupant === undefined ? t("Deleting the workroom") : t("Leaving the workroom")}
      </p>
      {occupant === undefined ? (
        <div className={styles.warn}>
          <p>{t("Cannot be undone")}</p>
          <p>{t("No AI can continue")}</p>
        </div>
      ) : null}
      {removed.lines > 0 || removed.pages > 0 ? (
        <p className={styles.text}>
          {t("Lines and pages to be removed: {lines} {pages}", { lines: removed.lines, pages: removed.pages })}
        </p>
      ) : null}
      <div className={styles.buttons}>
        <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
        {occupant === undefined ? null : (
          <ActionButton onClick={() => done(rooms.leave(occupant))}>{t("Leave the room")}</ActionButton>
        )}
        <ActionButton danger onClick={() => done(rooms.remove(row.room.id, occupant))}>
          {t("Delete the room")}
        </ActionButton>
      </div>
    </Dialog>
  )
}
