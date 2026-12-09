// 要素の見えている所: ビューの中で要素を囲む、はみ出しを切る要素（overflow が visible でない物。中のスクロールで隠れた所など）と
// Revealable の重なり。inert の中の物（重なった下に隠れたペインなど）は見えない。上に浮いた窓が覆う所も見えない。
// 鳥の道具で囲んだ所の物と字を拾うとき、隠れた物を拾わないために使う
import { FLOATING_ATTR } from "../utils/floating"
import type { ScreenBox } from "./bird-range"
import { inStandLayer } from "./layer"
import { revealablesAround } from "./revealable"

const overlap = (a: ScreenBox, b: ScreenBox): ScreenBox => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})

// 要素 at の中の箱（枠とスクロールバーを除いた所）の画面の位置
function innerBoxOf(at: Element): ScreenBox {
  const r = at.getBoundingClientRect()
  const left = r.left + at.clientLeft
  const top = r.top + at.clientTop
  return { left, top, right: left + at.clientWidth, bottom: top + at.clientHeight }
}

// 位置 position の要素の位置を決める箱（containing block）に、要素 at がなるか（at の style s）
function holdsPositioned(position: string, s: CSSStyleDeclaration): boolean {
  const transformed = s.transform !== "none" || s.filter !== "none" || /paint|layout|strict|content/.test(s.contain)
  if (position === "fixed") return transformed
  return transformed || s.position !== "static"
}

// ビュー view の中で、要素 el を囲む物で切られずに見えている所（el の四角そのものとは重ねない。見えなければ null）。
// 位置を決める箱が外にある物（position が absolute・fixed）は、その箱より内の要素では切らない
export function seenBoxIn(el: Element, view: Element): ScreenBox | null {
  if (el.closest("[inert]") !== null) return null
  let seen: ScreenBox = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  let position = getComputedStyle(el).position
  for (let at = el.parentElement; at && at !== view && view.contains(at); at = at.parentElement) {
    const s = getComputedStyle(at)
    if ((position === "absolute" || position === "fixed") && !holdsPositioned(position, s)) continue
    if (s.overflowX !== "visible" || s.overflowY !== "visible") seen = overlap(seen, innerBoxOf(at))
    position = s.position
  }
  for (const at of revealablesAround(el, view)) {
    const r = at.getBoundingClientRect()
    seen = overlap(seen, { left: r.left, top: r.top, right: r.right, bottom: r.bottom })
  }
  return seen.left < seen.right && seen.top < seen.bottom ? seen : null
}

// ビュー view の中の浮いた窓（FLOATING_WINDOW の印の物。スタンドのレイヤーの中の物は除く）の四角
export function floatingWindowsIn(view: Element): readonly { el: Element; box: ScreenBox }[] {
  return [...view.querySelectorAll(`[${FLOATING_ATTR}]`)]
    .filter(el => !inStandLayer(el))
    .map(el => {
      const r = el.getBoundingClientRect()
      return { el, box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }
    })
}

// 浮いた窓 windows のうち、要素 el を覆う物（el を中に持たない窓）の四角
export const coveringBoxes = (el: Element, windows: readonly { el: Element; box: ScreenBox }[]): ScreenBox[] =>
  windows.filter(w => !w.el.contains(el)).map(w => w.box)

// 四角 r の真ん中が、四角 boxes のどれかに入るか
export function centerCovered(r: ScreenBox, boxes: readonly ScreenBox[]): boolean {
  const x = (r.left + r.right) / 2
  const y = (r.top + r.bottom) / 2
  return boxes.some(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
}
