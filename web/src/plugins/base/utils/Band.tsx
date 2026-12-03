// 面の上端の見出し帯（下に線・少し違う地）。面の余白を打ち消して左右いっぱいに広げる。tall は見出しの高い帯、spread は両端に分ける。folded は畳んで中身の無い面の帯（下の線を引かず、面の下端まで広げる）
import type { ReactNode } from "react"
import styles from "./Band.module.css"

export function Band({
  tall,
  spread,
  folded,
  children,
}: {
  tall?: boolean
  spread?: boolean
  folded?: boolean
  children: ReactNode
}) {
  const classes = [styles.band, tall ? styles.tall : "", spread ? styles.spread : "", folded ? styles.folded : ""]
    .filter(Boolean)
    .join(" ")
  return <div className={classes}>{children}</div>
}
