// 要素の見えている所: ビューの中で要素を囲む、はみ出しを切る要素（overflow が visible でない物。中のスクロールで隠れた所など）と
// Revealable の重なり。inert の中の物（重なった下に隠れたペインなど）は見えない。
// 鳥の道具で囲んだ所の物と字を拾うとき、隠れた物を拾わないために使う
import type { ScreenBox } from "./bird-range"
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

// 要素 at（style s）が中の物をはみ出しで切るか（overflow が visible でない箱。inline・contents の物と SVG の要素は箱を持たないので切らない）
const clips = (at: Element, s: CSSStyleDeclaration): boolean =>
  (s.overflowX !== "visible" || s.overflowY !== "visible") &&
  s.display !== "inline" &&
  s.display !== "contents" &&
  !(at instanceof SVGElement)

// ビュー view の中で、要素 el を囲む物で切られずに見えている所（見えなければ null）。own なら el 自身が中の物を切る所も重ねる
// （el の中の字の見える所。el の四角そのものとは重ねない）。within を渡せば、その四角とも重ねる。
// 位置を決める箱が外にある物（position が absolute・fixed）は、その箱より内の要素では切らない
export function seenBoxIn(
  el: Element,
  view: Element,
  { own = false, within }: { own?: boolean; within?: ScreenBox } = {},
): ScreenBox | null {
  if (el.closest("[inert]") !== null) return null
  let seen: ScreenBox = within ?? { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  const self = getComputedStyle(el)
  if (own && clips(el, self)) seen = overlap(seen, innerBoxOf(el))
  let position = self.position
  for (let at = el.parentElement; at && at !== view && view.contains(at); at = at.parentElement) {
    const s = getComputedStyle(at)
    if ((position === "absolute" || position === "fixed") && !holdsPositioned(position, s)) continue
    if (clips(at, s)) seen = overlap(seen, innerBoxOf(at))
    position = s.position
  }
  for (const at of revealablesAround(el, view)) {
    const r = at.getBoundingClientRect()
    seen = overlap(seen, { left: r.left, top: r.top, right: r.right, bottom: r.bottom })
  }
  return seen.left < seen.right && seen.top < seen.bottom ? seen : null
}
