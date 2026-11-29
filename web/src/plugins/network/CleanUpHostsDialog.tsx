// つながらないホストを片付けるダイアログ（「ほかのホスト」の見出しの右のアイコンから開く）: つながっていないペアリングしたホストの行（チェック・ホストエイリアス・最後につながった時刻）。
// 最後につながってから STALE_AFTER より経った物には、開いたときにチェックを付けておく。［解く］で、チェックした物のペアリングを 1 つずつ解く（相手にも知らせる）
import { useState } from "react"
import { type DialogProps, useActions, useMessages, useRecords } from "../../plugin-api/ui"
import { ActionButton, Dialog, Elapsed, useHostPeers } from "../base/ui"
import { hostRows } from "./hosts"
import { kit } from "./kit"
import { pairedOf } from "./OtherHosts"
import styles from "./Pairing.module.css"
import { PAIRED_HOST, PAIRED_HOST_REMOVE } from "./pairing"

// 開いたときにチェックを付けておく、最後につながってからの長さ
const STALE_AFTER = 7 * 24 * 60 * 60 * 1000

export function CleanUpHostsDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const rows = hostRows(useRecords(PAIRED_HOST.id, { where: [] }), pairedOf(useHostPeers())).filter(
    r => r.live?.state !== "connected",
  )
  const [checked, setChecked] = useState<ReadonlySet<string>>(
    () =>
      new Set(rows.filter(r => Date.now() - Date.parse(r.record.lastConnectedAt) > STALE_AFTER).map(r => r.record.id)),
  )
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
                <span className={styles.name}>{r.label}</span>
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
