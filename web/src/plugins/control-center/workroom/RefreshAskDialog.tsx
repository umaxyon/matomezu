// ノートを直してコンテキストを減らすよう AI に頼む確認: 題の問いとその右の（？。説明は上に出し、送るを隠さない）、やり方の選び、送る・やめる。
// 送るのは、リフレッシュを頼むアクションの matomezu ペイロードだけで、送ったら閉じる（待ちの様子は持たない）。
// やり方の選び（会話のクリア・会話のコンパクト。初めはクリア）は、参加者の AI のプログラムが両方を名乗ったときだけ出し、各選択肢には AI のプログラムに流すコマンドを添える。
// 1 つだけなら選びを出さず、送るはそのやり方を頼む。
// 送るは、参加者の AI のプログラムがどのやり方も名乗っていなければ押せない。そのうち、起動し直せば押せるようになる（会話に matomezu の更新が入っていない）ときは、
// 送るの上に訳と（？）の直し方を出す。参加者がワークルームから居なくなれば、すぐ閉じる
import { useEffect, useState } from "react"
import { REFRESH_CLEAR, REFRESH_COMPACT, type RefreshMode } from "../../../plugin-api"
import type { DialogProps } from "../../../plugin-api/ui"
import { useActions, useMessages } from "../../../plugin-api/ui"
import { NO_OCCUPANT } from "../../base"
import { ActionButton, Dialog, HelpButton, RowChoices, useAskRefresh, useCanSend, useWorkroomRows } from "../../base/ui"
import { kit } from "../kit"
import styles from "./WorkroomLeaveDialog.module.css"

export function RefreshAskDialog({ args, onClose }: DialogProps<{ workroom: string; participant: string }>) {
  const t = useMessages(kit)
  const canSend = useCanSend()
  const { showToast } = useActions()
  const ask = useAskRefresh()
  const [mode, setMode] = useState<RefreshMode>(REFRESH_CLEAR)
  const row = useWorkroomRows().find(
    r => r.participant !== NO_OCCUPANT && r.participant.id === args.participant && r.room.id === args.workroom,
  )
  const gone = !row
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  if (gone) return null
  const modes = row.refreshModes
  const choosing = modes.includes(REFRESH_CLEAR) && modes.includes(REFRESH_COMPACT)
  const title = t("Send the instruction to reduce the context?")
  const failed = () => showToast({ kind: "warn", message: kit.message("Could not send the instruction") })
  return (
    <Dialog
      title={title}
      aside={<HelpButton text={t("What the instruction to reduce the context sends")} label={title} side="above" />}
      width={460}
      onClose={onClose}
    >
      {modes.length === 0 && row.pendingUpdate === "restart" ? (
        <div className={styles.warn}>
          <p className={styles.warnLine}>
            {t("The update is not in the session")}
            <HelpButton text={t("How to restart the AI session")} label={t("The update is not in the session")} />
          </p>
        </div>
      ) : null}
      {choosing ? (
        <div className={styles.modes}>
          <RowChoices
            label={t("How to reduce the context")}
            options={[
              { value: REFRESH_CLEAR, label: t("Clear (/clear)") },
              { value: REFRESH_COMPACT, label: t("Summarize and go on (/compact)") },
            ]}
            value={mode}
            onChange={setMode}
          />
        </div>
      ) : null}
      <div className={styles.buttons}>
        <ActionButton
          primary
          disabled={!canSend || modes.length === 0}
          onClick={() => {
            onClose()
            ask(args.workroom, args.participant, choosing ? mode : (modes[0] ?? REFRESH_CLEAR)).then(ok => {
              if (!ok) failed()
            }, failed)
          }}
        >
          {t("Send")}
        </ActionButton>
        <ActionButton onClick={onClose}>{t("Don't send")}</ActionButton>
      </div>
    </Dialog>
  )
}
