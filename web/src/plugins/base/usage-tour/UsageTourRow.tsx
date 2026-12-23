// 使い方のツアーの一覧の 1 行: 題と、薄い添え書き note、右にボタン（スロット usage-tour-rows に置くウィジェットも、この行を描く）
import type { ReactNode } from "react"
import styles from "./UsageTours.module.css"

export function UsageTourRow({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <li className={styles.row}>
      <span>
        {title} <span className={styles.count}>{note}</span>
      </span>
      {children}
    </li>
  )
}
