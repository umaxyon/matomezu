// つまみ（か、つまむ所）でドラッグして並べ替える（usePointerDrag）。
// 行の枠に dragRowProps と markClass、つまむ所（Grip など）に gripProps を付け、ghost をどこかに描く。つまんで動かすと、行の名前（label）の写しがポインタに付いてくる。
// ほかの行の上で離すと onMove(ドラッグした行, 離した行) を呼ぶ。行の並びの外（OUTSIDE px より外）で離すと取り消す。並びがスクロールする枠の中なら、端へ寄せている間スクロールする。
// ドラッグ中は、離したときに入るすき間（order は今の並び）の側の辺に、行が data-drop（before・after。ほかは none）を持ち、markClass の線が出る。axis は並びの向き（y は縦に並ぶ行、x は横に並ぶ列）
import { type ReactNode, useId } from "react"
import { DragGhost } from "./DragGhost"
import marks from "./DropMark.module.css"
import { NO_VIEW_AREA } from "./edge-pan"
import { overRow } from "./over-row"
import { NOT_DRAGGING, type PointerDrag, usePointerDrag } from "./usePointerDrag"

const OUTSIDE = 24 // 行の並びの外へ出たと見る px

export function useGripDrag(
  onMove: (dragging: string, over: string) => void,
  order: readonly string[],
  label: (id: string) => ReactNode,
  axis: "y" | "x" = "y",
) {
  // 行は data-reorder にこの並びの印を持つ（入れ子の別の並べ替えの行と分ける）
  const mark = useId()
  const rowEls = () =>
    [...document.querySelectorAll<HTMLElement>("[data-reorder]")].filter(el => el.dataset.reorder === mark)
  const overOf = (d: PointerDrag<string>) =>
    overRow(
      rowEls().map(el => ({ id: el.dataset.reorderId ?? "", box: el.getBoundingClientRect() })),
      d,
      axis,
      OUTSIDE,
    )
  // 行の並びをスクロールする枠（並びの向きにあふれている、いちばん近い親）
  const scroller = () => {
    for (let el = rowEls()[0]?.parentElement; el; el = el.parentElement) {
      if (axis === "x" ? el.scrollWidth > el.clientWidth : el.scrollHeight > el.clientHeight) {
        const flow = getComputedStyle(el)[axis === "x" ? "overflowX" : "overflowY"]
        if (flow === "auto" || flow === "scroll") return el
      }
    }
    return null
  }

  const pointer = usePointerDrag<string>(
    d => {
      const over = overOf(d)
      if (over !== null && over !== d.key) onMove(d.key, over)
    },
    {
      area: () => {
        const r = scroller()?.getBoundingClientRect()
        return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : NO_VIEW_AREA
      },
      pan: (dx, dy) => {
        const el = scroller()
        if (!el) return
        if (axis === "x") el.scrollLeft -= dx
        else el.scrollTop -= dy
      },
    },
  )
  const drag = pointer.drag === NOT_DRAGGING ? null : pointer.drag
  const over = drag && overOf(drag)
  // 離したときに入るすき間の側（入らない行は none）
  const dropAt = (id: string): "before" | "after" | "none" =>
    drag === null || over !== id || drag.key === id
      ? "none"
      : order.indexOf(drag.key) < order.indexOf(id)
        ? "after"
        : "before"

  const dragRowProps = (id: string) => ({
    "data-reorder": mark,
    "data-reorder-id": id,
    "data-dragging": id === drag?.key,
    "data-drop": dropAt(id),
  })
  // 写し（ドラッグしていなければ何も描かない）
  const ghost = (
    <>
      {drag && (
        <DragGhost x={drag.x} y={drag.y} grab={drag.grab.x}>
          {label(drag.key)}
        </DragGhost>
      )}
    </>
  )

  return { dragRowProps, gripProps: pointer.handlers, ghost, markClass: (axis === "x" ? marks.x : marks.y) ?? "" }
}

// つまむ所に付ける物（gripProps の返す物）
export type GripProps = ReturnType<ReturnType<typeof useGripDrag>["gripProps"]>
