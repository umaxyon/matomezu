// ポインタで掴んで動かすドラッグ（フック）: 掴む所に handlers(key) を付ける。押して DRAG_START px 動かすと始まり、離すまでポインタを捕まえて追う（drag が今の様子。ドラッグしていなければ NOT_DRAGGING）。
// 押している間は文字を選ばせない。離すと onDrop(離したときの様子)。Escape・ポインタの取り消し・捕まえを失ったとき（掴んだ所が消えたときも）は取り消す。ドラッグのあとの click は、掴んだ所にもその親にも渡さない。
// edge（ずらさないなら NO_DRAG_EDGE）を渡すと、ポインタを表示領域 area（窓の座標）の端へ寄せている間、pan でずらし続ける（edgePanner）。ずらすたびに drag を描き直す（使う側が落とす所を測り直せる）
import { type PointerEvent, useEffect, useRef, useState } from "react"
import { DRAG_START } from "./drag"
import { edgePanner, NO_VIEW_AREA } from "./edge-pan"

// ドラッグの様子: 掴んだ物の key、ポインタの位置（窓の座標）、掴んだ所の、掴む所の左上からの距離
export interface PointerDrag<K> {
  key: K
  x: number
  y: number
  grab: { x: number; y: number }
}

export interface DragEdge {
  area: () => { x: number; y: number; w: number; h: number } | typeof NO_VIEW_AREA
  pan: (dx: number, dy: number) => void
}

// ドラッグしていないときの drag
export const NOT_DRAGGING = "none"

// 端へ寄せてもずらさない
export const NO_DRAG_EDGE: DragEdge = { area: () => NO_VIEW_AREA, pan: () => {} }

const swallow = (e: MouseEvent) => {
  e.stopPropagation()
  e.preventDefault()
}
// 押している間は文字の選択を始めさせない（掴んだ所や、なぞった所の文字が選ばれない）
const noSelect = (e: Event) => e.preventDefault()
const holdSelection = () => document.addEventListener("selectstart", noSelect)
const releaseSelection = () => document.removeEventListener("selectstart", noSelect)

// 離したすぐあとの click を 1 回だけ呑む（離したのと同じ知らせの処理の間に来る。来なければ外す）
const swallowNextClick = () => {
  window.addEventListener("click", swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener("click", swallow, true))
}

export function usePointerDrag<K>(onDrop: (drag: PointerDrag<K>) => void, edge: DragEdge) {
  const [drag, setDrag] = useState<PointerDrag<K> | null>(null)
  // 押している物（cancelled: Escape で取り消したが、まだ離していない）
  const press = useRef<{ key: K; x: number; y: number; grab: { x: number; y: number }; cancelled: boolean } | null>(
    null,
  )
  const edgeRef = useRef(edge)
  edgeRef.current = edge
  const panner = useRef(
    edgePanner(
      () => edgeRef.current.area(),
      (dx, dy) => {
        edgeRef.current.pan(dx, dy)
        setDrag(d => d && { ...d })
      },
    ),
  ).current
  useEffect(
    () => () => {
      panner.stop()
      releaseSelection()
    },
    [panner],
  )

  const stop = () => {
    panner.stop()
    setDrag(null)
  }
  const stopRef = useRef(stop)
  stopRef.current = stop
  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !press.current) return
      e.stopPropagation()
      e.preventDefault()
      press.current.cancelled = true
      stopRef.current()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [dragging])

  // 取り消す（ポインタの取り消し・捕まえを失った。あとに click は来ない）
  const cancel = () => {
    if (!press.current) return
    press.current = null
    releaseSelection()
    stop()
  }
  const cancelRef = useRef(cancel)
  cancelRef.current = cancel
  // 掴んだ所が画面から消えると、捕まえを失った知らせは、掴んだ所でなく document に届く
  useEffect(() => {
    const onLost = (e: Event) => {
      if (e.target === document) cancelRef.current()
    }
    document.addEventListener("lostpointercapture", onLost)
    return () => document.removeEventListener("lostpointercapture", onLost)
  }, [])

  const shown: PointerDrag<K> | typeof NOT_DRAGGING = drag ?? NOT_DRAGGING
  return {
    drag: shown,
    handlers: (key: K) => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return
        const r = e.currentTarget.getBoundingClientRect()
        press.current = {
          key,
          x: e.clientX,
          y: e.clientY,
          grab: { x: e.clientX - r.left, y: e.clientY - r.top },
          cancelled: false,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
        holdSelection()
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const p = press.current
        if (!p || p.key !== key || p.cancelled) return
        if (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_START) return
        if (!drag) window.getSelection()?.removeAllRanges()
        const at = { x: e.clientX, y: e.clientY }
        setDrag({ key, ...at, grab: p.grab })
        panner.follow(at)
      },
      onPointerUp: () => {
        const p = press.current
        if (!p || p.key !== key) return
        press.current = null
        releaseSelection()
        if (p.cancelled) {
          swallowNextClick()
          return
        }
        const d = drag
        stop()
        if (!d) return
        swallowNextClick()
        onDrop(d)
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    }),
  }
}
