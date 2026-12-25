// 要素の中の箱を測る
import type { ScreenBox } from "./screen-box"

// 要素 el の中の箱（枠とスクロールバーを除いた所）の画面の位置
export function innerBoxOf(el: Element): ScreenBox {
  const r = el.getBoundingClientRect()
  const left = r.left + el.clientLeft
  const top = r.top + el.clientTop
  return { left, top, right: left + el.clientWidth, bottom: top + el.clientHeight }
}
