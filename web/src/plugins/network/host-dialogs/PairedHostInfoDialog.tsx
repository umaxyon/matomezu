// ペアリングしたホストの様子のダイアログ（詳しい所の歯車から開く）: つながっているか・つながっていなければ最後につながった時刻（常駐間通信プロトコルの版が合わないときは、その下に一言）、待ち受けアドレス、鍵の印（覚えた鍵と合わない相手が答えたときは、その横に一言）、
// そのホストから届く AI ラリーの回数制限（利用者が替える）。
// ホストが居なくなっていれば、すぐ閉じる
import { type DialogProps, useMessages } from "../../../plugin-api/ui"
import { ActionButton, Elapsed, NOT_TOLD } from "../../base/ui"
import { kit } from "../kit"
import { shownHostKey } from "../other-hosts/hosts"
import styles from "../other-hosts/OtherHosts.module.css"
import { ProtocolWarning } from "../other-hosts/ProtocolWarning"
import pairingStyles from "../Pairing.module.css"
import { HostDialog } from "./HostDialog"
import { RallyLimitField } from "./RallyLimitField"

export function PairedHostInfoDialog({ args, onClose }: DialogProps<{ pairedHost: string }>) {
  const t = useMessages(kit)
  return (
    <HostDialog pairedHost={args.pairedHost} title={t("About this host")} width={480} onClose={onClose}>
      {row => {
        const told = row.live?.addr
        const addr = told !== undefined && told !== NOT_TOLD ? told : row.record.addr
        return (
          <>
            <dl className={styles.facts}>
              <dt>{t("Connection")}</dt>
              <dd>
                <span className={styles.dot} data-connected={row.live?.state === "connected"} />
                {row.live?.state === "connected" ? t("Connected") : t("Not connected")}
                {row.live?.state === "connected" ? null : (
                  <span className={styles.seen}>
                    {t("Last connected")} <Elapsed at={row.record.lastConnectedAt} />
                  </span>
                )}
                <ProtocolWarning live={row.live} className={styles.warnBelow} block />
              </dd>
              <dt>{t("Listening at")}</dt>
              <dd>
                {row.live?.reverseOnly ? (
                  t("Connecting from the other host")
                ) : addr ? (
                  <code>{addr}</code>
                ) : (
                  t("Not known yet")
                )}
              </dd>
              <dt>{t("Key")}</dt>
              <dd>
                <code>{shownHostKey(row.record.hostId)}</code>
                {row.live?.state === "key-mismatch" ? (
                  <span className={styles.warn}>{t("The key does not match")}</span>
                ) : null}
              </dd>
              <RallyLimitField id={row.record.id} value={row.record.rallyLimit} />
            </dl>
            <div className={pairingStyles.buttons}>
              <ActionButton onClick={onClose}>{t("Close")}</ActionButton>
            </div>
          </>
        )
      }}
    </HostDialog>
  )
}
