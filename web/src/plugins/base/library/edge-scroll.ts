// 書庫の画面で行をドラッグしている間の、ツリーや中身の一覧のスクロール: ポインタの下のスクロールする範囲の、見えている所の上か下の端の帯へ寄せている間、
// その向きへスクロールし続ける（速さは edgeSpeed。リストの行の並びのスクロール items/list/edge-scroll.tsx と同じ動き）。ポインタを動かさなくても続く。
// 範囲の上や下へはみ出しても（ツリーの上の検索の入力など）、左右がその範囲の中なら、前に下に居た範囲を一番速くスクロールする。スクロールするたびに again を呼ぶ（落とす所を決め直す）
import { edgeSpeed } from "../utils"

// root の中の、el から上へたどって最初の、縦にスクロールできる要素
function scrollerOf(root: HTMLElement, el: Element | null): HTMLElement | null {
  for (let at = el; at && at !== root && root.contains(at); at = at.parentElement) {
    if (!(at instanceof HTMLElement) || at.scrollHeight <= at.clientHeight) continue
    const { overflowY } = getComputedStyle(at)
    if (overflowY === "auto" || overflowY === "scroll") return at
  }
  return null
}

export function libraryEdgeScroller(root: HTMLElement) {
  let frame = 0
  let last: { x: number; y: number; again: () => void } | null = null
  let area: HTMLElement | null = null // 前にポインタの下に在った、スクロールする範囲
  let prev = 0 // 前にスクロールした時刻（0 は止まっていた）
  let carry = 0 // 1px に満たない分（スクロールの位置は整数に丸められるため、次のコマへ持ち越す）
  const areaAt = (x: number, y: number): HTMLElement | null => {
    const under = scrollerOf(root, document.elementFromPoint(x, y))
    if (under) area = under
    else if (area) {
      const r = area.getBoundingClientRect()
      if (!area.isConnected || x < r.left || x > r.right || (y >= r.top && y <= r.bottom)) area = null
    }
    return area
  }
  const tick = (now: number) => {
    frame = 0
    const el = last && areaAt(last.x, last.y)
    if (!last || !el) return
    // 端は、範囲のうち窓の中に見えている所の端（範囲が窓の外へはみ出していても、見えている端へ寄せればスクロールする）
    const r = el.getBoundingClientRect()
    const v = edgeSpeed(last.y, Math.max(r.top, 0), Math.min(r.bottom, window.innerHeight))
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
      area = null
      prev = 0
      carry = 0
      if (frame) cancelAnimationFrame(frame)
      frame = 0
    },
  }
}
