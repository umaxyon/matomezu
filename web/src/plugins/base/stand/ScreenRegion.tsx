// 中身を包んで、画面区画を名乗る箱（タブの中身のように、同じ所に替わる中身を出すとき、中身ごとに区画を分ける）。
// 縦に並べる箱（タブの中身の所など）の残りの高さを埋め、中身と一緒にスクロールする。name は kit.name で頭を付け、データに残るので版をまたいで変えない
import type { ReactNode } from "react"
import { useScreenRegionRef } from "./anchor-context"
import styles from "./ScreenRegion.module.css"

export function ScreenRegion({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div ref={useScreenRegionRef(name)} className={styles.region}>
      {children}
    </div>
  )
}
