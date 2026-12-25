// スクロールで隠れたかを測る: 要素の見える範囲（中を切る祖先の内側を重ねた範囲）と、窓の上に重ねて出す物を、指す要素が見える範囲から外れたら閉じるフック
import { useEffect, useRef } from "react"
import { innerBoxOf } from "./inner-box"
import { overlapOf, type ScreenBox } from "./screen-box"

// 中を切る overflow の値
const CLIPS = /^(auto|scroll|hidden|clip)$/

// 要素 el の見える範囲（画面の上の位置）: 中を切る祖先（スクロールする物など）の、枠とスクロールバーを除いた内側を重ねた範囲
export function clipOf(el: Element): ScreenBox {
  let clip: ScreenBox = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  for (let up = el.parentElement; up; up = up.parentElement) {
    const css = getComputedStyle(up)
    if (!CLIPS.test(css.overflowX) && !CLIPS.test(css.overflowY)) continue
    clip = overlapOf(clip, innerBoxOf(up))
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
      const c = clipOf(anchor)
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
