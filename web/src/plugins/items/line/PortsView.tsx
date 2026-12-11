// 形から線を引く〇と、引いている間の、途中の線。〇は形の辺の真ん中の少し外に、画面の上で同じ大きさで出す（紙の倍率 --paper-zoom で打ち消す）。
// 途中の線は、引き始めた辺の真ん中からポインタまでの点線
import type { CSSProperties, PointerEvent } from "react"
import type { Point } from "../../../plugin-api"
import styles from "./PortsView.module.css"
import type { Side } from "./route-shape"

interface PortsProps {
  sides: readonly Side[] // 〇を出す辺
  inset: { l: number; t: number; r: number; b: number } // つながる範囲の、形の四角の四辺からの空き（〇をつながる範囲の辺の真ん中に出す）
  sideY?: number // 左右の〇の高さ（形の上の縁から。無ければつながる範囲の辺の真ん中）
  active: boolean // 線を引いている間（出している〇は押した〇）
  onStart(e: PointerEvent<HTMLDivElement>, side: Side): void
  onPointerMove(e: PointerEvent<HTMLDivElement>): void
  onPointerUp(e: PointerEvent<HTMLDivElement>): void
  onPointerCancel(e: PointerEvent<HTMLDivElement>): void
}

export function Ports({ sides, inset, sideY, active, onStart, ...handlers }: PortsProps) {
  return sides.map(side => (
    <div
      key={side}
      className={styles.port}
      style={
        {
          "--port-l": `${inset.l}px`,
          "--port-t": `${inset.t}px`,
          "--port-r": `${inset.r}px`,
          "--port-b": `${inset.b}px`,
          ...(sideY === undefined ? {} : { "--port-y": `${sideY}px` }),
        } as CSSProperties
      }
      data-port={side}
      data-on={active}
      onPointerDown={e => onStart(e, side)}
      {...handlers}
    />
  ))
}

export function LinkPreview({ from, to }: { from: Point; to: Point }) {
  return (
    <svg className={styles.preview} aria-hidden="true">
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
    </svg>
  )
}
