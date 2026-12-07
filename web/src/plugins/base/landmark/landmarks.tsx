// ランドマークの表: matomezu 外観枠の物の要素を、ランドマークの名前（列挙 landmark の値の id）で引く。表はビューの中だけの物で、データに残さない。
// 同じ名前の物はいくつも描かれる（分けて並べたスクリーン・描いたまま隠したスクリーン）ので、引くときに、窓の中で今見えている 1 つを選ぶ。
// メニューなどの入れ物の中で隠れている物は、入れ物が useLandmarkCover で名乗り出ていれば、holdLandmarkOpen で開いたままにして見せられる
import { useCallback, useRef } from "react"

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

// ランドマークを隠すことのある入れ物（下から上がるメニューなど）の印と、入れ物ごとの「開いたままにして」の受け口
const COVER_ATTR = "data-landmark-cover"
const covers = new WeakMap<Element, { current: (held: boolean) => void }>()

// 中のランドマークを隠すことのある入れ物が名乗り出る ref。hold(true) で開いたままにし、hold(false) で離す（離したあとの開け閉めは入れ物が決める）
export function useLandmarkCover(hold: (held: boolean) => void): (el: Element | null) => void {
  const latest = useRef(hold)
  latest.current = hold
  const last = useRef<Element | null>(null)
  return useCallback((el: Element | null) => {
    if (last.current) {
      covers.delete(last.current)
      last.current.removeAttribute(COVER_ATTR)
    }
    last.current = el
    if (el) {
      covers.set(el, latest)
      el.setAttribute(COVER_ATTR, "")
    }
  }, [])
}

// ランドマーク name が今見えていなければ、それを隠している入れ物（どれが見える所にあるかは入れ物が決めるので、描かれた全部）に開いたままにしてと頼み、
// 離す関数を返す（見えている・入れ物が無ければ何もしない）
export function holdLandmarkOpen(name: string): () => void {
  if (landmarkElement(name)) return () => {}
  const holders = [...(table.get(name) ?? [])].filter(el => el.isConnected).flatMap(coversAround)
  for (const h of holders) h(true)
  return () => {
    for (const h of holders) h(false)
  }
}

const coversAround = (el: Element): ((held: boolean) => void)[] => {
  const found: ((held: boolean) => void)[] = []
  for (let at = el.closest(`[${COVER_ATTR}]`); at; at = at.parentElement?.closest(`[${COVER_ATTR}]`) ?? null) {
    const c = covers.get(at)
    if (c) found.push(h => c.current(h))
  }
  return found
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
