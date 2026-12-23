// 許可の問いの吹き出し: ワークルームの行 row の参加者の AI のプログラムがツールの使用の許可を求めていて、画面で答えられる間、鳥（children）の右上の「?」を押せるボタンにする。
// 押すと、いちばん古い問いのダイアログを開く。画面で答えられなければ children だけを出す（鳥の「?」と、端末で答える案内は鳥が出す）。
// 答えはダイアログの中で利用者が押したときだけ渡す（答える口はプラグイン API に出さない）
import type { ReactNode } from "react"
import { useMessages } from "../../../ui/i18n"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { PERMISSION_ASK_DIALOG } from "./dialogs"
import { usePermissionAskOf } from "./hooks"
import styles from "./PermissionBalloon.module.css"
import { NO_OCCUPANT, type WorkroomRow } from "./rows"

export function PermissionBalloon({ row, children }: { row: Pick<WorkroomRow, "participant">; children: ReactNode }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const ask = usePermissionAskOf(row.participant === NO_OCCUPANT ? NO_OCCUPANT : row.participant.id)
  return (
    <span className={styles.wrap}>
      {children}
      {ask === undefined ? null : (
        <button
          type="button"
          className={styles.balloon}
          aria-label={t("Answer the permission question")}
          title={t("Answer the permission question")}
          onClick={() => openDialog(PERMISSION_ASK_DIALOG.id, { ask: ask.id })}
        >
          ?
        </button>
      )}
    </span>
  )
}
