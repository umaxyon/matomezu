// 退室の確認: 退室するワークルーム（鳥と名前）と、キャンセル・「部屋を出る」（空室になる）・「部屋を削除する」を出す。
// 「部屋を削除する」は、上に削除の確認を重ねる（キャンセルすると、退室の確認に戻る）。空室なら、削除の確認だけを出す。
// ワークルームが無くなっていれば、すぐ閉じる
import { useEffect, useState } from "react"
import type { DialogProps } from "../../../plugin-api/ui"
import { useMessages } from "../../../plugin-api/ui"
import { NO_OCCUPANT } from "../../base"
import {
  ActionButton,
  Confirm,
  Dialog,
  EmojiText,
  OwnBookContentsView,
  useWorkroomActions,
  useWorkroomRows,
} from "../../base/ui"
import { kit } from "../kit"
import { Bird } from "../participants/Bird"
import styles from "./WorkroomLeaveDialog.module.css"

export function WorkroomLeaveDialog({ args, onClose }: DialogProps<{ workroom: string }>) {
  const t = useMessages(kit)
  const row = useWorkroomRows().find(r => r.room.id === args.workroom)
  const rooms = useWorkroomActions()
  // 削除を確かめている参加者。確かめている間に参加者が替わったら、確認を引っ込める
  const [confirming, setConfirming] = useState<string | undefined>(undefined)
  const occupant = row && row.participant !== NO_OCCUPANT ? row.participant.id : undefined
  const gone = !row
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  if (gone) return null
  const done = (ok: boolean) => {
    if (ok) onClose()
  }
  // ワークルームを消すと、ワークルーム自身のワーカーブックが完全に消える
  const removing = (onCancel: () => void) => (
    <Confirm
      message={t("{name} will be deleted", { name: row.room.name })}
      detail={[
        ...(occupant === undefined ? [] : [t("The AI in it leaves too")]),
        t("No AI can continue"),
        t("Cannot be undone"),
      ]}
      content={<OwnBookContentsView room={args.workroom} className={styles.removed} />}
      ok={t("Delete the room")}
      cancel={t("Cancel")}
      danger
      onOk={() => done(rooms.remove(row.room.id, occupant))}
      onCancel={onCancel}
    />
  )
  if (occupant === undefined) return removing(onClose)
  return (
    <Dialog title={t("Leave")} width={440} onClose={onClose}>
      <p className={styles.text}>
        <span className={styles.room}>
          <Bird row={row} />
          <EmojiText text={row.room.name} />
        </span>
        {t("Leaving the workroom")}
      </p>
      <div className={styles.buttons}>
        <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
        <ActionButton onClick={() => done(rooms.leave(occupant))}>{t("Leave the room")}</ActionButton>
        <ActionButton danger onClick={() => setConfirming(occupant)}>
          {t("Delete the room")}
        </ActionButton>
      </div>
      {confirming === occupant && removing(() => setConfirming(undefined))}
    </Dialog>
  )
}
