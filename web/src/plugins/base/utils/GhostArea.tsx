// ゴーストエリア: 画面のいちばん手前の、ゴーストなどドラッグの間だけ出す物を描く所。
// 紙のように倍率で transform された中からでも、子を窓の座標（position: fixed）で描ける。ポインタを受けない。
// 描き始めたときにモーダルのダイアログが開いていれば、いちばん上のその中に描く（外に描くとダイアログの下に隠れる）。ダイアログが translate などを持っても、子は窓の座標のまま
import { type ReactNode, useState } from "react"
import { createPortal } from "react-dom"
import styles from "./GhostArea.module.css"
import { topModal, useLayerOrigin } from "./layer"

export function GhostArea({ children }: { children: ReactNode }) {
  const [host] = useState<Element>(() => topModal() ?? document.body)
  const origin = useLayerOrigin(host)
  return createPortal(
    <div className={styles.area} style={{ translate: `${-origin.x}px ${-origin.y}px` }} data-ghost-area>
      {children}
    </div>,
    host,
  )
}
