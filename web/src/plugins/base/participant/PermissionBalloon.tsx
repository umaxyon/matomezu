// 許可の問いの吹き出し: ワークルームの行 row の参加者の AI のプログラムがツールの使用の許可を求めていて、画面で答えられる間、鳥（children）の右上の「?」を押せるボタンにする。
// 押すと、いちばん古い問いのダイアログを開く。画面で答えられなければ、「!」（下の denied）が無い限り children だけを出す（鳥の「?」と、端末で答える案内は鳥が出す）。
// 答えはダイアログの中で利用者が押したときだけ渡す（答える口はプラグイン API に出さない）
import type { ReactNode } from "react"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { Tip } from "../utils/Tip"
import { PERMISSION_ASK_DIALOG, TOOL_DENIED_DIALOG } from "./dialogs"
import { usePermissionAskOf } from "./hooks"
import styles from "./PermissionBalloon.module.css"
import { NO_OCCUPANT, type WorkroomRow } from "./rows"

// denied は自動判定の断りの説明（改行で行を分ける）: 渡すと、断りで止まっている間「!」を出し、乗せるとその説明を、押すと断りのダイアログを開く。
// 許可の問いがあれば、そちらを先にする
export function PermissionBalloon({
  row,
  denied,
  children,
}: {
  row: Pick<WorkroomRow, "participant">
  denied?: string
  children: ReactNode
}) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const participant = row.participant === NO_OCCUPANT ? NO_OCCUPANT : row.participant.id
  const ask = usePermissionAskOf(participant)
  const denial = useMatomezuState(s => s.toolDenials.find(d => d.participant === participant))
  return (
    <span className={styles.wrap}>
      {children}
      {ask === undefined ? (
        denied && denial ? (
          <span className={styles.place}>
            <Tip text={denied} align="start">
              <button
                type="button"
                className={styles.balloon}
                aria-label={denied.replaceAll("\n", " ")}
                onClick={() => openDialog(TOOL_DENIED_DIALOG.id, { denial: denial.id })}
              >
                !
              </button>
            </Tip>
          </span>
        ) : null
      ) : (
        <button
          type="button"
          className={`${styles.place} ${styles.balloon}`}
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
