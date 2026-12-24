// マークポインタ: edgePinned のスタンドのアンカーの上の辺が見える所の外にある間（useStandAway）、スタンドの中の点 center を真ん中に描いていた
// 大きさ size の丸を、縁に寄せて出すボタン（囲むスクロールの外に隠れたときは、同じ縁の物とまとめた印にし、絵 gathered を出す）。押すと付けた物を見せる（onPress を渡せば、その代わりに onPress）。外に出ていなければ何も出さない（伝言で使う）
import type { MouseEvent, ReactNode } from "react"
import type { Point } from "../../../core/geom"
import { NOT_AWAY, useStandAway, useStandEdge } from "./anchors"
import { GatheredPointer } from "./GatheredPointer"
import { STAND_MARGIN } from "./stand-place"

export function StandPointer({
  center,
  size,
  label,
  className,
  onPress,
  gathered,
  children,
}: {
  center: Point
  size: number
  label: string // 押すと何をするか（「〇〇を見せる」など）
  className?: string
  onPress?: (e: MouseEvent<HTMLButtonElement>) => void
  gathered: { look: string; icon: ReactNode } // まとめた印に出す絵と、その種類
  children: ReactNode
}) {
  const away = useStandAway()
  const edge = useStandEdge()
  if (away === NOT_AWAY) return null
  if (edge) return <GatheredPointer at={edge} {...gathered} label={label} onPress={onPress ?? away.show} />
  const at = away.pin(center, size / 2 + STAND_MARGIN)
  return (
    <div
      data-away="true"
      style={{ transform: `translate(${(at.x - size / 2).toString()}px, ${(at.y - size / 2).toString()}px)` }}
    >
      <button
        type="button"
        className={className}
        aria-label={label}
        title={label}
        onClick={onPress ?? away.show}
        data-mark-pointer
      >
        {children}
      </button>
    </div>
  )
}
