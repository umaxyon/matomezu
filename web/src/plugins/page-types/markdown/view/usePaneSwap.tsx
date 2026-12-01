// ペインの見出しのドラッグ（フック）: 並べた 2 つのペインの見出しを掴み、もう片方のペインの上で離すと入れ替える（onSwap。base の usePointerDrag）。
// ドラッグ中は掴んだ見出しの写しをポインタに付け、もう片方のペインの上にあるかを over で返す。そのほかの所で離したら取り消す
import { useRef } from "react"
import { NO_DRAG_EDGE, NOT_DRAGGING, type PointerDrag, usePointerDrag } from "../../../base/ui"
import type { Pane } from "../panes"

// ドラッグ中の様子: 掴んだペイン、ポインタの位置（画面の座標）、掴んだ所の見出しの左上からの距離、もう片方のペインの上か
export interface PaneDrag {
  pane: Pane
  x: number
  y: number
  grab: { x: number; y: number }
  over: boolean
}

export function usePaneSwap(onSwap: () => void) {
  const sections = useRef(new Map<Pane, HTMLElement>())
  // もう片方のペインの上か
  const overOf = (d: PointerDrag<Pane>) => {
    const other = [...sections.current].find(([k]) => k !== d.key)?.[1]?.getBoundingClientRect()
    return !!other && d.x >= other.left && d.x <= other.right && d.y >= other.top && d.y <= other.bottom
  }
  const pointer = usePointerDrag<Pane>(d => {
    if (overOf(d)) onSwap()
  }, NO_DRAG_EDGE)
  const p = pointer.drag
  const drag: PaneDrag | null =
    p === NOT_DRAGGING ? null : { pane: p.key, x: p.x, y: p.y, grab: p.grab, over: overOf(p) }
  return {
    drag,
    // ペインの要素を覚える（もう片方のペインの上かを測る）
    section: (pane: Pane) => (el: HTMLElement | null) => {
      if (el) sections.current.set(pane, el)
      else sections.current.delete(pane)
    },
    // 見出しを掴む・動かす・離す
    handlers: pointer.handlers,
  }
}
