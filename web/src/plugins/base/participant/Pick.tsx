// 選択肢 1 つ（中は見えないラジオボタン。参加を受け入れるダイアログの鳥と、鳥の配色の並びが使う）
import type { ReactNode } from "react"
import styles from "./Participant.module.css"

export function Pick({
  title,
  checked,
  onPick,
  group,
  children,
}: {
  title: string
  checked: boolean
  onPick: () => void
  group: string
  children: ReactNode
}) {
  return (
    <label className={styles.pick} title={title}>
      <input
        type="radio"
        className={styles.radio}
        name={group}
        aria-label={title}
        checked={checked}
        onChange={onPick}
      />
      {children}
    </label>
  )
}
