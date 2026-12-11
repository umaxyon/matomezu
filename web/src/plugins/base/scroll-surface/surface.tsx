// スクロールする所を知らせるフック: 紙を置かず scrollSurface の印を書いたプレゼンテーションのビューが使う（index.ts）
import { useCallback, useLayoutEffect, useRef, useState } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { Point, Size } from "../../../core/geom"
import { usePluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useStageHere } from "../../../ui/scope"
import { kit } from "../kit"
import { usePrinting } from "../print-preview/printing"
import { shrinkTo } from "../utils/shrink"
import { isZoomWheel } from "../zoom/wheel"
import { centerOf, keepPoint, type SurfaceLayout, scrollToShow } from "./geometry"
import { SURFACE_ASK, SURFACE_SEEN, type SurfaceSeen } from "./states"

// useScrollSurface が返す物: スクロールする要素に付ける ref の scroll、倍率を当てる中身の要素に付ける ref の content、中身に当てる倍率 zoom
// （見える所が中身の幅より狭いときに縮めて収める倍率と、ステージの倍率をかけた物）
export interface ScrollSurfaceRefs {
  scroll(el: HTMLElement | null): void
  content(el: HTMLElement | null): void
  zoom: number
  // 今の見える所の幅で測った、中身に当てる倍率（zoom を描き直す前に、親のレイアウトの効果などから読む。スクロールする要素がまだ無ければ zoom）
  zoomNow(): number
}

// スクロールする要素 scroll の中の、中身の要素 content（広さ size）の今の並び（測る）
function layoutOf(scroll: HTMLElement, content: HTMLElement, size: Size): SurfaceLayout {
  const outer = scroll.getBoundingClientRect()
  const inner = content.getBoundingClientRect()
  return {
    at: { x: inner.left - outer.left - scroll.clientLeft, y: inner.top - outer.top - scroll.clientTop },
    scale: size.w > 0 ? inner.width / size.w : 1,
    view: { w: scroll.clientWidth, h: scroll.clientHeight },
  }
}

// スクロールする要素 scroll の見える所の幅（スクロールバーを除く。小数まで測って切り捨てる）
const roomOf = (scroll: HTMLElement): number =>
  Math.floor(scroll.getBoundingClientRect().width - (scroll.offsetWidth - scroll.clientWidth))

// 向け先のステージで、ビューがスクロールする所を知らせているか（index.ts の scrollSurfaceOf に渡す）
export const useSurfaceTold = (): boolean => usePluginState(kit, SURFACE_SEEN) !== NO_STATE

const sameSeen = (a: SurfaceSeen, b: SurfaceSeen): boolean => JSON.stringify(a) === JSON.stringify(b)

// ビューのスクロールする所を、向け先のステージに知らせる。size は中身の広さ（倍率を当てる前の px。幅はふつうページの紙の幅）。
// 測った広さと並びはステージのプラグイン状態に置き（スクロール・大きさが変わるたびに、描くごとに 1 回）、頼まれた中身の点を左上に出す。
// 中身には、返した zoom をビューが当てる（CSS の zoom など）。見える所が中身の幅より狭いときだけ、中身の幅のまま縮めて収め、その見え方を倍率 1 とする。
// 幅は小数まで測って切り捨てる（clientWidth の四捨五入で 1px 未満はみ出し、横のスクロールバーが出ないように）。ステージの倍率が変わったら、当て所（中で回した Ctrl+ホイールの位置。
// 無ければ見える所の真ん中）の下の中身が動かないようにスクロールを合わせる（同時に頼まれていれば、頼まれた所を出す）。
// ステージの外で描くときと、印刷区画の中で描くときは知らせず、ステージの倍率は当てない
export function useScrollSurface(size: Size): ScrollSurfaceRefs {
  const inStage = useStageHere(st => st !== null)
  const printing = usePrinting()
  const on = inStage && !printing
  const zoom = useStageHere(st => (on && st ? st.zoom : 1)) // ステージの倍率
  const ask = usePluginState(kit, SURFACE_ASK)
  const setSeen = useSetPluginState(kit, SURFACE_SEEN)
  const resetSeen = useResetPluginState(kit, SURFACE_SEEN)
  const [scroll, setScroll] = useState<HTMLElement | null>(null)
  const scrollNow = useRef<HTMLElement | null>(null) // 付けたばかりの要素も読めるように（state は次に描くまで変わらない）
  const [content, setContent] = useState<HTMLElement | null>(null)
  const [room, setRoom] = useState(0) // 見える所の幅（スクロールバーを除く）
  const sizeNow = useRef(size)
  sizeNow.current = size
  const last = useRef<SurfaceLayout | null>(null) // 最後に測った並び（倍率が変わる前の並びを、変わったあとに使う）
  const told = useRef<SurfaceSeen | null>(null) // 最後に置いた値
  const at = useRef<Point | null>(null) // 次に倍率が変わったときに保つ、見える所の点（Ctrl+ホイールの位置。1 度当てたら捨てる）
  const handled = useRef(ask) // 出し終えた頼み（知らせる前に置かれた頼みは出さない）
  // 測って、変わっていれば置く
  const tell = useCallback(() => {
    if (!on || !scroll || !content) return
    const layout = layoutOf(scroll, content, sizeNow.current)
    last.current = layout
    const seen = { size: sizeNow.current, layout }
    if (told.current && sameSeen(told.current, seen)) return
    told.current = seen
    setSeen(seen)
  }, [on, scroll, content, setSeen])
  // スクロール・大きさが変わったら測り直す（置くのは描くごとに 1 回）。外したら置いた値を消す
  useLayoutEffect(() => {
    if (!on || !scroll || !content) return
    tell()
    let frame = 0
    const measure = () => {
      last.current = layoutOf(scroll, content, sizeNow.current)
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          tell()
        })
    }
    // 中で回した Ctrl+ホイールの位置を、次に倍率が変わったときの当て所にする（ホイールは止めない。拡大縮小はステージが受ける）
    const onWheel = (e: WheelEvent) => {
      if (!isZoomWheel(e)) return
      const r = scroll.getBoundingClientRect()
      at.current = { x: e.clientX - r.left - scroll.clientLeft, y: e.clientY - r.top - scroll.clientTop }
    }
    const watch = new ResizeObserver(measure)
    watch.observe(scroll)
    watch.observe(content)
    scroll.addEventListener("scroll", measure, { passive: true })
    scroll.addEventListener("wheel", onWheel, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      scroll.removeEventListener("scroll", measure)
      scroll.removeEventListener("wheel", onWheel)
      told.current = null
      resetSeen()
    }
  }, [on, scroll, content, tell, resetSeen])
  // 見える所の幅を測る
  useLayoutEffect(() => {
    if (!scroll) return
    const measure = () => setRoom(roomOf(scroll))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(scroll)
    return () => watch.disconnect()
  }, [scroll])
  // 広さが変わったら置き直す
  useLayoutEffect(() => {
    if (told.current && (told.current.size.w !== size.w || told.current.size.h !== size.h)) tell()
  })
  // 倍率が変わったら、当て所の下の中身を動かさない。頼まれたら、頼まれた中身の点を左上に出す
  // biome-ignore lint/correctness/useExhaustiveDependencies: 倍率か頼みが変わったときだけ合わせる
  useLayoutEffect(() => {
    if (!on || !scroll || !content) return
    const before = last.current
    const after = layoutOf(scroll, content, sizeNow.current)
    if (ask !== handled.current && ask !== NO_STATE) {
      const d = scrollToShow(after, ask.to)
      scroll.scrollBy({ left: d.x, top: d.y })
    } else if (before && after.scale !== before.scale) {
      const d = keepPoint(at.current ?? centerOf(before), before, after)
      scroll.scrollBy({ left: d.x, top: d.y })
    }
    handled.current = ask
    at.current = null
    tell()
  }, [zoom, ask])
  const zoomNow = useCallback(() => {
    const el = scrollNow.current
    return shrinkTo(el ? roomOf(el) : room, sizeNow.current.w) * zoom
  }, [room, zoom])
  return {
    scroll: useCallback((el: HTMLElement | null) => {
      scrollNow.current = el
      setScroll(el)
    }, []),
    content: useCallback((el: HTMLElement | null) => setContent(el), []),
    zoom: shrinkTo(room, size.w) * zoom,
    zoomNow,
  }
}
