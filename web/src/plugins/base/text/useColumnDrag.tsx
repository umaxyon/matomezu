// 列の端のつまみのドラッグ（BlocksView と CaptionBodyView が共に使う）: つまみを横にドラッグしている間、その列の幅を dragged で渡し、離したら onWidth に
// 列の id と幅を渡す（中いっぱいになれば FULL_WIDTH。押したときに見えていた幅のままなら呼ばない）。つまみを押す・離す・ダブルクリックするのは、つまみを置いた形には届けない
import { type PointerEvent, useRef, useState } from "react"
import { NO_STAGE } from "../../../core/stage"
import { useReadStage } from "../../../ui/view-hooks"
import { toPaperDelta } from "../utils/paper-delta"
import { type ColumnSide, FULL_WIDTH } from "./column"

export type ColumnWidth = number | typeof FULL_WIDTH

// つまみを置く列: id・書いてある幅（無ければ中いっぱい）・端 side を紙の上で dx だけ動かしたときの幅
export interface DragColumn {
  id: string
  width: number | undefined
  widthAfter: (side: ColumnSide, dx: number) => ColumnWidth
}

export function useColumnDrag(onWidth: (id: string, width: ColumnWidth) => void) {
  // ステージは、つまみを動かしたときに倍率だけを読む（選んだ物が変わっても、描き直さない）
  const readStage = useReadStage()
  // つかんでいるポインタ・つかんだ側・画面の上の始めの x と、その列の今の幅（動かしていなければ null）
  const grab = useRef<{ pointer: number; side: ColumnSide; start: number } | null>(null)
  const [dragged, setDragged] = useState<{ id: string; width: ColumnWidth } | null>(null)
  const widthAt = (column: DragColumn, side: ColumnSide, clientX: number, start: number): ColumnWidth => {
    const at = readStage()
    return at === NO_STAGE ? FULL_WIDTH : column.widthAfter(side, toPaperDelta(at, { x: clientX - start, y: 0 }).x)
  }
  // 列 column の端 side のつまみに付ける物
  const grip = (column: DragColumn, side: ColumnSide) => ({
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      grab.current = { pointer: e.pointerId, side, start: e.clientX }
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const g = grab.current
      if (g?.pointer === e.pointerId) setDragged({ id: column.id, width: widthAt(column, g.side, e.clientX, g.start) })
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      const g = grab.current
      if (g?.pointer !== e.pointerId) return
      e.stopPropagation()
      grab.current = null
      setDragged(null)
      const next = widthAt(column, g.side, e.clientX, g.start)
      // 書いてある幅は、中に収めた見えている幅と違うことがあるので、動かさないときの幅と比べる
      if (next !== column.widthAfter(g.side, 0)) onWidth(column.id, next)
    },
    onPointerCancel: () => {
      grab.current = null
      setDragged(null)
    },
    onDoubleClick: (e: { stopPropagation(): void }) => e.stopPropagation(),
  })
  return { dragged, grip }
}
