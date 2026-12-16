// スクロールして見える所へずらす: 利用者がスクロールできる入れ物だけを、要素が収まるまで動かす（隠して切る入れ物は、閉じたパネルなどなので動かさない）

// 見える所の端と要素の間（抜いた所の枠が切れないゆとり）
const MARGIN = 12

// 要素 el が見える所へ入れ物をずらし、戻す関数を返す（ずらさずに済めば null）。戻すのは、自分がずらした所のままの入れ物だけ
export function scrollToSee(el: HTMLElement): (() => void) | null {
  const undos: (() => void)[] = []
  for (let at = el.parentElement; at; at = at.parentElement) {
    const can = scrollsOf(at)
    if (!can.x && !can.y) continue
    const box = viewOf(at)
    const r = el.getBoundingClientRect()
    const left = can.x ? shift(r.left, r.right, Math.max(0, box.left), Math.min(innerWidth, box.right)) : 0
    const top = can.y ? shift(r.top, r.bottom, Math.max(0, box.top), Math.min(innerHeight, box.bottom)) : 0
    if (left === 0 && top === 0) continue
    const was = { left: at.scrollLeft, top: at.scrollTop }
    at.scrollTo({ left: was.left + left, top: was.top + top, behavior: "instant" })
    const now = { left: at.scrollLeft, top: at.scrollTop }
    if (now.left === was.left && now.top === was.top) continue
    undos.push(() => {
      if (at.scrollLeft === now.left && at.scrollTop === now.top) at.scrollTo({ ...was, behavior: "instant" })
    })
  }
  if (undos.length === 0) return null
  return () => {
    for (const undo of undos.reverse()) undo()
  }
}

// 利用者が el を横 x・縦 y にスクロールできるか
function scrollsOf(el: HTMLElement): { x: boolean; y: boolean } {
  const root = el === document.scrollingElement
  const { overflowX, overflowY } = getComputedStyle(el)
  const can = (overflow: string) => overflow === "auto" || overflow === "scroll" || (root && overflow === "visible")
  return {
    x: el.scrollWidth > el.clientWidth && can(overflowX),
    y: el.scrollHeight > el.clientHeight && can(overflowY),
  }
}

// 入れ物 el の、中身が見える所（窓の座標）
function viewOf(el: HTMLElement) {
  if (el === document.scrollingElement) return { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
  const r = el.getBoundingClientRect()
  const left = r.left + el.clientLeft
  const top = r.top + el.clientTop
  return { left, top, right: left + el.clientWidth, bottom: top + el.clientHeight }
}

// 見える所 from〜to に、start〜end を収めるためにスクロールする量（収まっていれば 0。入りきらなければ、始まりを合わせる）
export function shift(start: number, end: number, from: number, to: number): number {
  if (start >= from && end <= to) return 0
  if (end - start + 2 * MARGIN >= to - from || start < from) return Math.round(start - from - MARGIN)
  return Math.round(end - to + MARGIN)
}
