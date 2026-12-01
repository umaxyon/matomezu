// ドラッグの写し（ゴースト）: 掴んだ物の名前を、ポインタに付いてくる小さな札にしてゴーストエリアに描く。
// x・y はポインタの位置（窓の座標）、grab は掴んだ所の、掴んだ物の左端からの距離（札の左端を掴んだ物の左端にそろえる）。札の縦の真ん中をポインタに合わせる
import type { ReactNode } from "react"
import styles from "./DragGhost.module.css"
import { GhostArea } from "./GhostArea"

const HEIGHT = 25 // 札の高さ（DragGhost.module.css の height と同じ）

export function DragGhost({ x, y, grab, children }: { x: number; y: number; grab: number; children: ReactNode }) {
  return (
    <GhostArea>
      <div className={styles.ghost} style={{ left: x - grab, top: y - HEIGHT / 2 }} data-drag-ghost>
        {children}
      </div>
    </GhostArea>
  )
}
