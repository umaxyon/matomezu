// コンテンツエリアに重ねる画面の 1 枚。出す方に替わった方が上から滑り込み、それまで出していた 1 枚の上に重なる（滑り込む間、裏にはその 1 枚が見える）。最初の表示では滑り込ませない。
// 出していない物は、描いたまま押せなくする（出している 1 枚の下に隠れているので、キーでも読み上げでも届かせない）
import type { ReactNode } from "react"
import styles from "./ScreenPane.module.css"

export function ScreenPane({
  shown,
  previous,
  slideIn,
  children,
}: {
  shown: boolean
  previous: boolean
  slideIn: boolean
  children: ReactNode
}) {
  return (
    <div
      className={styles.pane}
      data-shown={shown}
      data-previous={previous}
      data-slide-in={slideIn}
      aria-hidden={!shown}
      inert={!shown}
    >
      {children}
    </div>
  )
}
