// スクロールで隠れたかを測る: 要素の見える範囲（中を切る祖先の内側を重ねた範囲）と、窓の上に重ねて出す物を、指す要素が見える範囲から外れたら閉じるフック
import { useEffect, useRef } from "react"
import { innerBoxOf } from "./inner-box"
import { isModal } from "./layer"
import { overlapOf, type ScreenBox } from "./screen-box"

// 位置 position の要素の位置を決める箱（containing block）に、要素 at がなるか（at の style s）
function holdsPositioned(position: string, s: CSSStyleDeclaration): boolean {
  const transformed =
    [s.transform, s.translate, s.rotate, s.scale, s.perspective, s.filter].some(v => v && v !== "none") ||
    /paint|layout|strict|content/.test(s.contain)
  if (position === "fixed") return transformed
  return transformed || s.position !== "static"
}

// 中を切る overflow の値
const CLIPS = /^(auto|scroll|hidden|clip)$/

// 要素 at（style s）が中の物をはみ出しで切るか（overflow が visible でない箱。inline・contents の物と SVG の要素は箱を持たないので切らない）
const clips = (at: Element, s: CSSStyleDeclaration): boolean =>
  (CLIPS.test(s.overflowX) || CLIPS.test(s.overflowY)) &&
  s.display !== "inline" &&
  s.display !== "contents" &&
  !(at instanceof SVGElement)

// 要素 el の見える範囲（画面の上の位置）: view（無ければ文書）の中で el を囲み、はみ出しを切る要素（スクロールする物など）の、枠とスクロールバーを除いた内側を重ねた範囲。
// own なら el 自身が中の物を切る所も重ねる。
// 位置を決める箱が外にある物（position が absolute・fixed）は、その箱より内の要素では切らない。
// モーダルのダイアログはいちばん上の層に出るので、それ自身も中の物も、ダイアログの外の要素では切らない
export function clipBoxOf(
  el: Element,
  view: Element = document.documentElement,
  { own = false }: { own?: boolean } = {},
): ScreenBox {
  let clip: ScreenBox = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  const self = getComputedStyle(el)
  if (own && clips(el, self)) clip = overlapOf(clip, innerBoxOf(el))
  if (isModal(el)) return clip
  let position = self.position
  for (let at = el.parentElement; at && at !== view && view.contains(at); at = at.parentElement) {
    const s = getComputedStyle(at)
    const held = (position !== "absolute" && position !== "fixed") || holdsPositioned(position, s)
    if (held && clips(at, s)) clip = overlapOf(clip, innerBoxOf(at))
    if (isModal(at)) break
    if (held) position = s.position
  }
  return clip
}

// 窓の上に重ねて出した物を、指す要素 anchor が中を切る祖先のスクロールで見える範囲から外れたら閉じる（onClose）。
// 測るのはスクロールと窓の大きさが変わったとき。大きさの無い要素（描かれていない物）は測らない
export function useCloseWhenScrolledOut(anchor: Element | null | undefined, onClose: () => void) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!anchor) return
    const check = () => {
      const r = anchor.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) return
      const c = clipBoxOf(anchor)
      if (r.right <= c.left || r.left >= c.right || r.bottom <= c.top || r.top >= c.bottom) close.current()
    }
    window.addEventListener("scroll", check, true)
    window.addEventListener("resize", check)
    return () => {
      window.removeEventListener("scroll", check, true)
      window.removeEventListener("resize", check)
    }
  }, [anchor])
}
