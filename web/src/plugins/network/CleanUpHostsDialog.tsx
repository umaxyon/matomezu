// つながらないホストを片付けるダイアログ（「ほかのホスト」の見出しの右のアイコンから開く）: つながっていないペアリングしたホストの行（チェック・ホストエイリアス・最後につながった時刻）。
// 最後につながってから 7 日より経った物（hosts.ts の staleIds）には、開いたときにチェックを付けておく。［解く］で、チェックした物のペアリングを 1 つずつ解く（相手にも知らせる）
import { useState } from "react"
import { type DialogProps, useActions, useMessages, useRecords } from "../../plugin-api/ui"
import { ActionButton, Dialog, Elapsed, EmojiText, useHostPeers } from "../base/ui"
import { hostRows, notConnected, staleIds } from "./hosts"
import { kit } from "./kit"
import { pairedOf } from "./OtherHosts"
import styles from "./Pairing.module.css"
import { PAIRED_HOST, PAIRED_HOST_REMOVE } from "./pairing"

export function CleanUpHostsDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const rows = notConnected(hostRows(useRecords(PAIRED_HOST.id, { where: [] }), pairedOf(useHostPeers())))
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set(staleIds(rows, Date.now())))
  const picked = rows.filter(r => checked.has(r.record.id))
  const toggle = (id: string) =>
    setChecked(now => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const unpair = () => {
    for (const r of picked) perform(PAIRED_HOST_REMOVE.id, {}, { record: r.record.id })
    onClose()
  }
  return (
    <Dialog title={t("Clean up hosts that are not connected")} width={480} onClose={onClose}>
      <p className={styles.request}>{t("Unpairing tells the other host too")}</p>
      {rows.length === 0 ? (
        <p className={styles.muted}>{t("Every paired host is connected")}</p>
      ) : (
        <ul className={styles.found}>
          {rows.map(r => (
            <li key={r.record.id}>
              <label className={styles.foundRow}>
                <input type="checkbox" checked={checked.has(r.record.id)} onChange={() => toggle(r.record.id)} />
                <span className={styles.name}>
                  <EmojiText text={r.label} />
                </span>
                <span className={styles.when}>
                  {t("Last connected")} <Elapsed at={r.record.lastConnectedAt} />
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.buttons}>
        <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
        <ActionButton danger disabled={picked.length === 0} onClick={unpair}>
          {t("Unpair button")}
        </ActionButton>
      </div>
    </Dialog>
  )
}
