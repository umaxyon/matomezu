// 1 つの物に、クリックとダブルクリックで別の動きを持たせるフック。ダブルクリックの 1 回目のクリックで、クリックの動きを起こさない。
// ブラウザはダブルクリックと見なす間隔（OS の設定）を出さないので、1 回目のクリック（detail が 1）を CLICK_WAIT_MS だけ待ち、
// その間に 2 回目（detail が 2）が来ればダブルクリック、来なければクリックとする。3 回目より後は何もしない。キーで押した（detail が 0）ときは待たずにクリック。
// 待っている間に、押した物の外が押されるか、キーが押されたら（修飾キーだけと、押し続けの繰り返しは除く）、待っているクリックを捨てる（押した物の吹き出しが、ほかの操作のあとに遅れて出て焦点を奪わない）
import type { MouseEvent } from "react"
import { useEffect, useRef } from "react"

export const CLICK_WAIT_MS = 250

// 押しても待っているクリックを捨てないキー（修飾キーだけ）
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"])

// キーで押したときの、押した点 at の値（押した点が無い）
export const BY_KEY = "key"
// 押された物 el と、押した点 at（キーで押したなら BY_KEY）
export interface Clicked {
  el: HTMLElement
  at: { x: number; y: number } | typeof BY_KEY
}

export function useClickOrDouble(
  onClick: (c: Clicked) => void,
  onDouble: () => void,
): (e: MouseEvent<HTMLElement>) => void {
  // 待っているクリックをやめる物（待っていなければ undefined）
  const pending = useRef<(() => void) | undefined>(undefined)
  const latest = useRef({ onClick, onDouble })
  latest.current = { onClick, onDouble }
  useEffect(() => () => pending.current?.(), [])
  return e => {
    pending.current?.()
    if (e.detail > 2) return
    if (e.detail === 2) return latest.current.onDouble()
    const c: Clicked = { el: e.currentTarget, at: e.detail === 0 ? BY_KEY : { x: e.clientX, y: e.clientY } }
    if (e.detail === 0) return latest.current.onClick(c)
    const elsewhere = (p: PointerEvent) => {
      if (!(p.target instanceof Node && c.el.contains(p.target))) stop()
    }
    const keyed = (k: KeyboardEvent) => {
      if (!k.repeat && !MODIFIERS.has(k.key)) stop()
    }
    const timer = setTimeout(() => {
      stop()
      latest.current.onClick(c)
    }, CLICK_WAIT_MS)
    const stop = () => {
      clearTimeout(timer)
      document.removeEventListener("pointerdown", elsewhere, true)
      document.removeEventListener("keydown", keyed, true)
      pending.current = undefined
    }
    document.addEventListener("pointerdown", elsewhere, true)
    document.addEventListener("keydown", keyed, true)
    pending.current = stop
  }
}
