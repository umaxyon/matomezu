// 題の帯と、右上の最大化ボタンを持つ領域（書庫・タスクボード）。帯の右は、最大化ボタンを避けて空ける。actions は帯の題の右に並べる物（歯車など）、center は帯の中ほどに置く物
import type { ReactNode } from "react"
import { Band } from "./Band"
import { MaxButton } from "./MaxButton"
import styles from "./TitledArea.module.css"

export function TitledArea({
  title,
  actions,
  center,
  maximized,
  onToggleMaximize,
  className,
  children,
}: {
  title: ReactNode
  actions?: ReactNode
  center?: ReactNode
  maximized: boolean
  onToggleMaximize: () => void
  className?: string
  children?: ReactNode
}) {
  return (
    <section className={className ? `${styles.area} ${className}` : styles.area}>
      <MaxButton maximized={maximized} onToggle={onToggleMaximize} />
      <Band tall>
        {center === undefined ? (
          <>
            <h3 className={styles.title}>{title}</h3>
            {actions}
          </>
        ) : (
          <div className={styles.row}>
            <div className={styles.side}>
              <h3 className={styles.title}>{title}</h3>
              {actions}
            </div>
            <div className={styles.center}>{center}</div>
            <div className={styles.side} />
          </div>
        )}
      </Band>
      {children}
    </section>
  )
}
