// 紙のビューのアイテムの大きさを変えるドラッグ: 四辺と四隅をつかんで動かし、離したときに paper-resize（辺はその辺だけ、角は 2 つの辺を動かす）。
// ドラッグの途中の動いた量だけをビューに持つ
import { type PointerEvent, useRef, useState } from "react"
import type { Point, StageView } from "../../../plugin-api"
import { useCommand } from "../../../plugin-api/ui"
import { type Edges, toPaperDelta } from "../../base"
import { PAPER_RESIZE } from "../placing"

// 大きさを変えているドラッグ: つかんだ辺と、押したときのポインタの位置
interface Stretch {
  pointer: number
  item: string
  edges: Edges
  start: Point
  ratio: boolean // 幅と高さの比を保つか（最後に動かしたときに Shift を押していたか。離すときは、見えていた形にする）
}

// ステージ stage の、アイテムの大きさを変えるドラッグ。
// 返すのは、つかんだ所が受けるポインタの知らせと、大きさを変えられるか enabled（paper-resize を押せるか）・
// 大きさを変えている途中の物 stretching（アイテムとつかんだ辺と、紙の上で動いた量と、比を保つか。変えていなければ null）・動かしている途中のアイテム resizing（動いていなければ null）
export function useStretch(stage: StageView) {
  const resize = useCommand(PAPER_RESIZE.id)
  const stretch = useRef<Stretch | null>(null)
  const [stretched, setStretched] = useState<Point>({ x: 0, y: 0 }) // 大きさを変えているドラッグの、画面の上で動いた量

  const startStretch = (e: PointerEvent<HTMLDivElement>, item: string, edges: Edges) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    stretch.current = { pointer: e.pointerId, item, edges, start: { x: e.clientX, y: e.clientY }, ratio: false }
  }
  const moveStretch = (e: PointerEvent<HTMLDivElement>) => {
    const st = stretch.current
    if (st?.pointer !== e.pointerId) return
    st.ratio = e.shiftKey
    setStretched({ x: e.clientX - st.start.x, y: e.clientY - st.start.y })
  }
  const endStretch = (e: PointerEvent<HTMLDivElement>, drop: boolean) => {
    const st = stretch.current
    if (st?.pointer !== e.pointerId) return
    stretch.current = null
    setStretched({ x: 0, y: 0 })
    if (drop && (stretched.x !== 0 || stretched.y !== 0))
      resize.run({ item: st.item, edges: st.edges, by: stretched, ratio: st.ratio })
  }
  const stretching = stretch.current && {
    item: stretch.current.item,
    edges: stretch.current.edges,
    by: toPaperDelta(stage, stretched),
    ratio: stretch.current.ratio,
  }
  const resizing = stretch.current && (stretched.x !== 0 || stretched.y !== 0) ? stretch.current.item : null
  return { enabled: resize.enabled, stretching, resizing, startStretch, moveStretch, endStretch }
}
