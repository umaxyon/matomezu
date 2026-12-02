// ペアリングしたホストについてのダイアログの枠 HostDialog: 頭にホスト（ホストエイリアス）。
// ホストが居なくなっていれば、すぐ閉じる
import { type ReactNode, useEffect } from "react"
import { Dialog, EmojiText, type PeerLive } from "../../base/ui"
import type { HostRow } from "../other-hosts/hosts"
import { usePairedHostRow } from "../other-hosts/useHostRows"
import styles from "../Pairing.module.css"

export function HostDialog({
  pairedHost,
  title,
  width,
  onClose,
  children,
}: {
  pairedHost: string
  title: string
  width: number
  onClose: () => void
  children: (row: HostRow<PeerLive>) => ReactNode
}) {
  const row = usePairedHostRow(pairedHost)
  const gone = !row
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  if (!row) return null
  return (
    <Dialog title={title} width={width} onClose={onClose}>
      <p className={styles.request}>
        <span className={styles.name}>
          <EmojiText text={row.label} />
        </span>
      </p>
      {children(row)}
    </Dialog>
  )
}
