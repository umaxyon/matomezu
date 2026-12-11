// ドラッグの間の、ポインタの下のスクロールする要素のスクロール: その要素の上か下の端の帯へ寄せている間、その向きへスクロールし続ける（速さは edgeSpeed）。
// ポインタを動かさなくても続く。スクロールするたびに again を呼ぶ（落とす所を決め直す）。どの要素をスクロールするかは scrollerAt が決める
import { edgeSpeed } from "./edge-speed"

// 端の帯をどこに取るか: EDGES_SHOWN は要素のうち窓の中に見えている所の端（要素が窓の外へはみ出していても、見えている端へ寄せればスクロールする）、
// EDGES_WHOLE は要素そのものの端
export const EDGES_SHOWN = "shown"
export const EDGES_WHOLE = "whole"
export type EdgesOf = typeof EDGES_SHOWN | typeof EDGES_WHOLE

// ポインタの下にスクロールする要素が無いときの、scrollerAt の返す値（スクロールしない）
export const NO_SCROLLER = "none"

// scrollerAt: ポインタ（画面の座標）の下の、スクロールする要素（無ければ NO_SCROLLER）
export function edgeScroller(scrollerAt: (x: number, y: number) => HTMLElement | typeof NO_SCROLLER, edges: EdgesOf) {
  let frame = 0
  let last: { x: number; y: number; again: () => void } | null = null
  let prev = 0 // 前にスクロールした時刻（0 は止まっていた）
  let carry = 0 // 1px に満たない分（スクロールの位置は整数に丸められるため、次のコマへ持ち越す）
  const tick = (now: number) => {
    frame = 0
    if (!last) return
    const el = scrollerAt(last.x, last.y)
    if (el === NO_SCROLLER) return
    const r = el.getBoundingClientRect()
    const v =
      edges === EDGES_SHOWN
        ? edgeSpeed(last.y, Math.max(r.top, 0), Math.min(r.bottom, window.innerHeight))
        : edgeSpeed(last.y, r.top, r.bottom)
    if (v === 0) {
      prev = 0
      carry = 0
      return
    }
    // 前のコマからの時間（止まっていたら 1 コマ分。間が空いても一度に飛ばない）
    const dt = Math.min(prev ? now - prev : 16, 50) / 1000
    prev = now
    const m = carry + v * dt
    const dy = Math.trunc(m)
    carry = m - dy
    if (dy !== 0) {
      const before = el.scrollTop
      el.scrollTop += dy
      if (el.scrollTop === before) return // もう進めない（上か下の端）
      last.again()
    }
    frame = requestAnimationFrame(tick)
  }
  return {
    follow(x: number, y: number, again: () => void) {
      last = { x, y, again }
      if (!frame) frame = requestAnimationFrame(tick)
    },
    stop() {
      last = null
      prev = 0
      carry = 0
      if (frame) cancelAnimationFrame(frame)
      frame = 0
    },
  }
}
