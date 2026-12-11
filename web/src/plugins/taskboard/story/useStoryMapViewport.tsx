// ストーリーの地図の窓（StoryMap が使う）: 倍率（下の帯のボタンと Ctrl+ホイール）・全体を見せる・空いた所のドラッグで面をずらす・カードを引くときの窓の端の送り。
// 倍率はこの窓の中だけに持ち、ボタンとホイールの動きはステージと同じ（base の nextZoomStep・wheelScale。ホイールはポインタの下の面の点を動かさない）。
// 倍率を変えたときに移るスクロールの位置は、新しい倍率で描き直したあとにスクロールする
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { isZoomWheel, keepPoint, nextZoomStep, wheelScale } from "../../base"
import { type DragEdge, NO_DRAG_EDGE } from "../../base/ui"
import { clampZoom, fitView } from "./map-geometry"

// onEmptyTap は、空いた所を押して動かさずに離したときに呼ぶ
export function useStoryMapViewport(onEmptyTap: () => void) {
  const [zoom, setZoom] = useState(1)
  const viewport = useRef<HTMLDivElement>(null)
  const scrollTo = useRef<{ left: number; top: number } | null>(null) // 倍率を変えたとき、新しい倍率で描いてから移るスクロールの位置
  const zoomNext = useRef(1) // 描く倍率（続けて回したホイールは、描く前でもこれから次を決める）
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

  const zoomTo = (next: number) => {
    zoomNext.current = next
    setZoom(next)
  }
  // 倍率を dir の向きの次の刻みへ（下の帯のボタン）
  const zoomBy = (dir: 1 | -1) => zoomTo(clampZoom(nextZoomStep(zoomNext.current, dir)))

  // 全体を見せる: 並びの位置 positions が窓に収まる倍率に変え、その倍率で描いた後にスクロールする
  const fit = (positions: Parameters<typeof fitView>[0]) => {
    const el = viewport.current
    const to = el ? fitView(positions, { w: el.clientWidth, h: el.clientHeight }) : undefined
    if (!el || !to) return
    if (to.zoom === zoom) return el.scrollTo(to.left, to.top)
    scrollTo.current = { left: to.left, top: to.top }
    zoomTo(to.zoom)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: 倍率が変わって描いた直後に、全体を見せる位置へ移る
  useLayoutEffect(() => {
    const to = scrollTo.current
    scrollTo.current = null
    if (to) viewport.current?.scrollTo(to.left, to.top)
  }, [zoom])

  // Ctrl+ホイールで拡大縮小（ページの拡大を止めるので、受け身でない聞き手で受ける）。面の左上の窓の中の位置は、移る前のスクロールの位置から出す
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!isZoomWheel(e)) return
      e.preventDefault()
      const before = zoomNext.current
      const after = clampZoom(before * wheelScale(e.deltaY))
      const f = face.current?.getBoundingClientRect()
      if (after === before || !f) return
      const r = el.getBoundingClientRect()
      const at = { x: e.clientX - r.left - el.clientLeft, y: e.clientY - r.top - el.clientTop }
      const left = scrollTo.current?.left ?? el.scrollLeft
      const top = scrollTo.current?.top ?? el.scrollTop
      const origin = {
        x: f.left - r.left - el.clientLeft + el.scrollLeft - left,
        y: f.top - r.top - el.clientTop + el.scrollTop - top,
      }
      const view = { w: el.clientWidth, h: el.clientHeight }
      const d = keepPoint(at, { at: origin, scale: before, view }, { at: origin, scale: after, view })
      scrollTo.current = { left: left + d.x, top: top + d.y }
      zoomNext.current = after
      setZoom(after)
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
