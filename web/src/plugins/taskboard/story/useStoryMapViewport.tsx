// ストーリーの地図の窓（StoryMap が使う）: 倍率（下の帯のボタンと Ctrl+ホイール）・全体を見せる・空いた所のドラッグで面をずらす・カードを引くときの窓の端の送り。
// 倍率はこの窓の中だけに持つ。全体を見せるときは、倍率を変えて描き直したあとにスクロールする
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { type DragEdge, NO_DRAG_EDGE } from "../../base/ui"
import { fitView, zoomed } from "./map-geometry"

// onEmptyTap は、空いた所を押して動かさずに離したときに呼ぶ
export function useStoryMapViewport(onEmptyTap: () => void) {
  const [zoom, setZoom] = useState(1)
  const viewport = useRef<HTMLDivElement>(null)
  const scrollTo = useRef<{ left: number; top: number } | null>(null) // 全体を見せるとき、新しい倍率で描いてから移るスクロールの位置
  const face = useRef<HTMLDivElement>(null)

  // 窓の座標を、倍率 1 の面の上の点に
  const toFace = (x: number, y: number) => {
    const r = face.current?.getBoundingClientRect()
    return r ? { x: (x - r.left) / zoom, y: (y - r.top) / zoom } : { x: 0, y: 0 }
  }
  const edge: DragEdge = {
    area: () => {
      const r = viewport.current?.getBoundingClientRect()
      return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : NO_DRAG_EDGE.area()
    },
    pan: (dx: number, dy: number) => viewport.current?.scrollBy(dx, dy),
  }

  // 倍率を steps 刻み変える（下の帯のボタン）
  const zoomBy = (steps: number) => setZoom(z => zoomed(z, steps))

  // 全体を見せる: 並びの位置 positions が窓に収まる倍率に変え、その倍率で描いた後にスクロールする
  const fit = (positions: Parameters<typeof fitView>[0]) => {
    const el = viewport.current
    const to = el ? fitView(positions, { w: el.clientWidth, h: el.clientHeight }) : undefined
    if (!el || !to) return
    if (to.zoom === zoom) return el.scrollTo(to.left, to.top)
    scrollTo.current = { left: to.left, top: to.top }
    setZoom(to.zoom)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: 倍率が変わって描いた直後に、全体を見せる位置へ移る
  useLayoutEffect(() => {
    const to = scrollTo.current
    scrollTo.current = null
    if (to) viewport.current?.scrollTo(to.left, to.top)
  }, [zoom])

  // Ctrl+ホイールで拡大縮小（ページの拡大を止めるので、受け身でない聞き手で受ける）
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setZoom(z => zoomed(z, e.deltaY < 0 ? 1 : -1))
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  // 空いた所のドラッグで面をずらす（動かさずに離せば、選びを外す）
  const pan = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const panHandlers = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || e.target !== e.currentTarget || !viewport.current) return
      pan.current = {
        x: e.clientX,
        y: e.clientY,
        left: viewport.current.scrollLeft,
        top: viewport.current.scrollTop,
        moved: false,
      }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const p = pan.current
      if (!p || !viewport.current) return
      const dx = e.clientX - p.x
      const dy = e.clientY - p.y
      if (!p.moved && Math.hypot(dx, dy) < 4) return
      p.moved = true
      viewport.current.scrollLeft = p.left - dx
      viewport.current.scrollTop = p.top - dy
    },
    onPointerUp: () => {
      if (pan.current && !pan.current.moved) onEmptyTap()
      pan.current = null
    },
    onPointerCancel: () => {
      pan.current = null
    },
  }

  return { zoom, zoomBy, viewport, face, toFace, edge, fit, panHandlers }
}
