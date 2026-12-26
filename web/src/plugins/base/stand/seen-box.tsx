// 要素の見えている所: ビューの中で要素を囲む、はみ出しを切る要素（utils の clipBoxOf が測る。中のスクロールで隠れた所など）と
// Revealable の重なり。inert の中の物（重なった下に隠れたペインなど）は見えない。
// 物が今の画面で切られずに見える所を答え、隠れた物を拾わない・開いた物を切られない所に収めるのに使う。
// 送れば見せられる物の立てる所と縁の向きは、anchor-find の measureIn が答える
import { hasArea, overlapOf, type ScreenBox } from "../utils/screen-box"
import { clipBoxOf } from "../utils/scroll-clip"
import { revealablesAround } from "./revealable"

// ビュー view の中で、要素 el を囲む物で切られずに見えている所（見えなければ null）。own なら el 自身が中の物を切る所も重ねる
// （el の中の字の見える所。el の四角そのものとは重ねない）。within を渡せば、その四角とも重ねる
export function seenBoxIn(
  el: Element,
  view: Element,
  { own = false, within }: { own?: boolean; within?: ScreenBox } = {},
): ScreenBox | null {
  if (el.closest("[inert]") !== null) return null
  const clip = clipBoxOf(el, view, { own })
  let seen = within ? overlapOf(clip, within) : clip
  for (const at of revealablesAround(el, view)) {
    seen = overlapOf(seen, at.getBoundingClientRect())
  }
  return hasArea(seen) ? seen : null
}
