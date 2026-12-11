// 書庫の画面で行をドラッグしている間の、ツリーや中身の一覧のスクロール: ポインタの下のスクロールする範囲の、見えている所の上か下の端の帯へ寄せている間、
// その向きへスクロールし続ける（utils の edgeScroller）。
// 範囲の上や下へはみ出しても（ツリーの上の検索の入力など）、左右がその範囲の中なら、前に下に居た範囲を一番速くスクロールする
import { EDGES_SHOWN, edgeScroller, NO_SCROLLER } from "../utils/edge-scroll"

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
  let area: HTMLElement | null = null // 前にポインタの下に在った、スクロールする範囲
  const areaAt = (x: number, y: number): HTMLElement | null => {
    const under = scrollerOf(root, document.elementFromPoint(x, y))
    if (under) area = under
    else if (area) {
      const r = area.getBoundingClientRect()
      if (!area.isConnected || x < r.left || x > r.right || (y >= r.top && y <= r.bottom)) area = null
    }
    return area
  }
  const scroller = edgeScroller((x, y) => areaAt(x, y) ?? NO_SCROLLER, EDGES_SHOWN)
  return {
    follow: scroller.follow,
    stop() {
      area = null
      scroller.stop()
    },
  }
}
