// Revealable: 中の物の見え方を自分で変えるビューが、外から「この id の物を見えるようにして」と頼まれる口。中の物をどう見せるか（中のスクロールなど）は、実装する側だけが知る。
// 実装は、見え方を変える要素に useRevealable の ref を付けて名乗り出る。頼む側（右サイドパネルなど）は実装を知らず、物の要素を囲む Revealable に内側から外側へ頼むだけ。
// reveal は画面の上の見え方だけを変え、ブックのデータは変えない。reveal から返ったときには、物の位置が決まっていること。
// 中の物を隠す入れ物（下から上がるメニューなど）は hold で、離されるまで中の要素を見せたまま持つ（ツアーがメニューの中のランドマークを指す間など）
import { useCallback, useRef } from "react"

// 名乗り出た要素の印（物の要素から外側へたどって探すため）
const REVEALABLE_ATTR = "data-revealable"

// 要素 el を囲む、名乗り出た要素（outer の内側だけ。内側から外側の順）
export function revealablesAround(el: Element, outer: Element): Element[] {
  const found: Element[] = []
  for (let at = nextRevealable(el); at && at !== outer && outer.contains(at); at = nextRevealable(at)) found.push(at)
  return found
}
const nextRevealable = (at: Element) => at.parentElement?.closest(`[${REVEALABLE_ATTR}]`) ?? null

// reveal と hold の少なくとも一方を実装する。reveal は自分の中の id の物を見えるようにし（自分の中に無ければ何もしない）、
// hold は自分の中の要素 el を、返した関数で離されるまで見せたまま持つ（重ねて頼まれても、土台が数えて、最初の 1 つで持ち、最後の 1 つで離す）
export type Revealable =
  | { reveal(id: string): void; hold?(el: Element): () => void }
  | { reveal?(id: string): void; hold(el: Element): () => void }

// 要素ごとの実装（名乗り出た要素の印は revealable-dom.ts）
const registered = new WeakMap<Element, { current: Revealable }>()
// 見せたまま持っている要素ごとの、頼まれている数と離す関数
const holding = new WeakMap<Element, { count: number; release: () => void }>()

// revealable を名乗り出る ref を返す（見え方を変える要素に付ける。描き直しで実装が替わっても、付け直さない）
export function useRevealable(revealable: Revealable): (el: Element | null) => void {
  const latest = useRef(revealable)
  latest.current = revealable
  const last = useRef<Element | null>(null)
  return useCallback((el: Element | null) => {
    if (last.current) {
      registered.delete(last.current)
      last.current.removeAttribute(REVEALABLE_ATTR)
    }
    last.current = el
    if (el) {
      registered.set(el, latest)
      el.setAttribute(REVEALABLE_ATTR, "")
    }
  }, [])
}

// 要素 el を囲む Revealable（outer の内側だけ）に、内側から外側の順で、id の物を見えるようにと頼む
export function revealAround(el: Element, outer: Element, id: string): void {
  for (const at of revealablesAround(el, outer)) registered.get(at)?.current.reveal?.(id)
}

// 要素 el を囲む Revealable（窓の中の全部）に、内側から外側の順で、el を見せたまま持つよう頼み、まとめて離す関数を返す
export function holdAround(el: Element): () => void {
  const releases = revealablesAround(el, document.documentElement).flatMap(at => {
    const held = holding.get(at)
    if (held) {
      held.count += 1
      return [() => letGo(at)]
    }
    const hold = registered.get(at)?.current.hold
    if (!hold) return []
    holding.set(at, { count: 1, release: hold(el) })
    return [() => letGo(at)]
  })
  let released = false
  return () => {
    if (released) return
    released = true
    for (const release of releases) release()
  }
}

function letGo(at: Element): void {
  const held = holding.get(at)
  if (!held) return
  held.count -= 1
  if (held.count > 0) return
  holding.delete(at)
  held.release()
}
