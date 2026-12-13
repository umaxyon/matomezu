// 並びが替わったとき、縦に動いた要素を元の位置から滑らせる（FLIP）。動きを減らす設定では動かさない。
// 元の位置は from で決める: "last" は並びが替わる前の位置、"snapshot" は並べ替えを確定する直前に snapshot で取った位置（取っていなければ動かさない）。
// 要素には register(id) を ref に渡す
import { useLayoutEffect, useRef } from "react"
import { MOTION_MS } from "./motion-ms"
import { reducedMotion } from "./reduced-motion"

const SLIDE_MS = MOTION_MS
const CLEAR_MS = SLIDE_MS + 20 // 動き終えてから transition の指定を外すまでの待ち

const topsOf = (elements: ReadonlyMap<string, HTMLElement>) =>
  new Map([...elements].map(([id, el]) => [id, el.getBoundingClientRect().top]))

export function useRowSlide(order: readonly string[], { from = "last" }: { from?: "last" | "snapshot" } = {}) {
  const elements = useRef(new Map<string, HTMLElement>())
  const tops = useRef<Map<string, number> | null>(null)
  // 並びは中身で比べる（並びが同じ描画では、行の位置を測らない）
  const key = order.join("\n")
  const drawn = useRef(key)
  // 並びが替わる描画では、DOM はまだ前の並びなので、ここで元の位置を取る（前の描画のあとにスクロールしても、ずれない）
  if (from === "last" && drawn.current !== key) tops.current = topsOf(elements.current)

  // 並びが替わった描画の直後に、元の位置との差を動かす
  useLayoutEffect(() => {
    drawn.current = key
    const before = tops.current
    tops.current = null
    if (!before || reducedMotion()) return
    const now = topsOf(elements.current)
    for (const [id, el] of elements.current) {
      const was = before.get(id)
      const top = now.get(id)
      if (was === undefined || top === undefined || Math.abs(was - top) <= 1) continue
      el.style.transition = "none"
      el.style.transform = `translateY(${was - top}px)`
      el.getBoundingClientRect() // 元の位置を描かせてから、transition を戻して動かす
      el.style.transition = `transform ${SLIDE_MS}ms ease`
      el.style.transform = ""
      window.setTimeout(() => {
        el.style.transition = ""
      }, CLEAR_MS)
    }
  }, [key])

  const register = (id: string) => (el: HTMLElement | null) => {
    if (el) elements.current.set(id, el)
    else elements.current.delete(id)
  }
  const snapshot = () => {
    tops.current = topsOf(elements.current)
  }
  return { register, snapshot }
}
