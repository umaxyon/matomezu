// 下に線を引いた小見出し（チケットの画面のナレッジ・履歴、ストーリーの地図の右の枠の本文・進捗）。aside は右に寄せて置くコンポーネント
import type { ReactNode } from "react"
import styles from "./SectionHead.module.css"

export function SectionHead({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className={styles.sectionHead}>
      <span>{children}</span>
      {aside}
    </div>
  )
}
