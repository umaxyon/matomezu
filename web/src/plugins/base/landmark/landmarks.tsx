// ランドマークの表: matomezu 外観枠の物の要素を、ランドマークの名前（列挙 landmark の値の id）で引く。表はビューの中だけの物で、データに残さない。
// 同じ名前の物はいくつも描かれる（分けて並べたスクリーン・描いたまま隠したスクリーン）ので、引くときに、窓の中で今見えている 1 つを選ぶ。
// メニューなどの入れ物の中で隠れている物は、入れ物が Revealable の hold を実装していれば、holdLandmarkOpen で開いたままにして見せられる
import { useCallback, useRef } from "react"
import { holdAround } from "../stand/revealable"

const table = new Map<string, Set<HTMLElement>>()

// 自分の要素にランドマーク name を付ける ref（要素が外れたら表から除く）
export function useLandmarkRef<E extends HTMLElement>(name: string): (el: E | null) => void {
  const held = useRef<E | null>(null)
  return useCallback(
    (el: E | null) => {
      if (held.current) table.get(name)?.delete(held.current)
      held.current = el
      if (!el) return
      const set = table.get(name) ?? new Set<HTMLElement>()
      set.add(el)
      table.set(name, set)
    },
    [name],
  )
}

// ランドマーク name が今見えていなければ、それを囲む入れ物（どれが見える所にあるかは入れ物が決めるので、描かれた全部）に見せたまま持つよう頼み、
// 離す関数を返す（見えていれば何もしない）
export function holdLandmarkOpen(name: string): () => void {
  if (landmarkElement(name)) return () => {}
  const releases = [...(table.get(name) ?? [])].filter(el => el.isConnected).map(holdAround)
  return () => {
    for (const release of releases) release()
  }
}

// ランドマーク name の、窓の中で今見えている要素（隠れている・大きさが無い・窓の外の物は選ばない。無ければ null）
export function landmarkElement(name: string): HTMLElement | null {
  for (const el of table.get(name) ?? []) if (shownInWindow(el)) return el
  return null
}

function shownInWindow(el: HTMLElement): boolean {
  if (!el.isConnected || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false
  if (el.closest("[inert]")) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight
}
