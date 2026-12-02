// 未配達のメッセージのダイアログ（「ほかのホスト」の行の封筒から開く）: このホストの AI がそのホストへ送って届かず、このホストが送り直しを待つ物を送った順に、
// 1 通ずつ「送り手 → 送り先」・本文の頭・送ってからの時間と［捨てる］（捨てると、送り手の AI に届かなかった事が知らされる）。
// 届いた物・捨てた物は一覧から消え、無くなったら一言を出す。ホストが居なくなっていれば、すぐ閉じる
import { type DialogProps, useMessages } from "../../../plugin-api/ui"
import { ActionButton, Elapsed, EmojiText, OneLineText, useAskHosts } from "../../base/ui"
import { kit } from "../kit"
import styles from "../Pairing.module.css"
import { HostDialog } from "./HostDialog"

export function HeldMessagesDialog({ args, onClose }: DialogProps<{ pairedHost: string }>) {
  const t = useMessages(kit)
  const ask = useAskHosts()
  return (
    <HostDialog pairedHost={args.pairedHost} title={t("Undelivered messages")} width={520} onClose={onClose}>
      {row => {
        const messages = row.live?.heldMessages ?? []
        return (
          <>
            <p className={styles.muted}>
              {t("They are sent again when this host connects with that host (dropped after 24 hours)")}
            </p>
            {messages.length === 0 ? (
              <p className={styles.muted}>{t("No undelivered messages")}</p>
            ) : (
              <ul className={styles.held}>
                {messages.map(m => (
                  <li key={m.id} className={styles.heldRow}>
                    <span className={styles.heldText}>
                      <span className={styles.name}>
                        <EmojiText text={`${m.from} → ${m.to}`} />
                      </span>
                      <OneLineText className={styles.gist} text={m.gist} />
                    </span>
                    <span className={styles.when}>
                      <Elapsed at={m.sentAt} />
                    </span>
                    <ActionButton
                      danger
                      onClick={() => void ask({ kind: "drop-held", host: row.record.hostId, id: m.id }).catch(() => {})}
                    >
                      {t("Drop")}
                    </ActionButton>
                  </li>
                ))}
              </ul>
            )}
            <div className={styles.buttons}>
              <ActionButton onClick={onClose}>{t("Close")}</ActionButton>
            </div>
          </>
        )
      }}
    </HostDialog>
  )
}
