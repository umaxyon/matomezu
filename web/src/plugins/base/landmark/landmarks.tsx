// ランドマークの表: matomezu 外観枠の物の要素を、ランドマークの名前（列挙 landmark の値の id）で引く。表はビューの中だけの物で、データに残さない。
// 同じ名前の物はいくつも描かれる（分けて並べたスクリーン・描いたまま隠したスクリーン）ので、引くときに、窓の中で今見えている 1 つを選ぶ。
// メニューなどの入れ物の中で隠れている物は、入れ物が Revealable の hold を実装していれば、presentLandmark で開いたままにして見せられる。
// ランドマークの準備: 描くプラグインは、そのランドマークを指して意味の通る様子にする関数（その画面を出す・物を選ぶ・メニューを開く。戻す関数を返す）を、
// いつも描かれている入れ物の要素に結んで登録できる（useLandmarkPrepare）。presentLandmark は、窓の中で入れ物が見えている 1 つの準備を呼ぶ。
// 準備が出す物（そのボタンが出す画面など）にもランドマークがあれば、その名前を準備に添えられる（landmarkShownWith で引き、ツアーはどちらも抜いて見せる）
import { useCallback, useRef } from "react"
import { holdAround } from "../stand/revealable"

const table = new Map<string, Set<HTMLElement>>()

// 準備 1 つ: 結んだ入れ物の要素と、準備の関数（描き直しで替わっても付け直さない）
type Preparer = { el: HTMLElement; prepare: { current: () => () => void }; shows: string | undefined }
const preparers = new Map<string, Set<Preparer>>()
// 準備を呼ぶのを、入れ物が見えるまで待つ描画の回数（ツアーが画面を替えた・ツアー用データを作った直後は、入れ物がまだ描かれておらず、準備も登録されていない）
const WAIT_FRAMES = 30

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

// 並ぶ物のどれにもランドマーク name を付ける ref（1 つの ref を、いくつもの要素に付けてよい。要素が外れたら表から除く）
export function useLandmarkRefs(name: string): (el: HTMLElement | null) => () => void {
  return useCallback(
    el => {
      const set = table.get(name) ?? new Set<HTMLElement>()
      if (el) set.add(el)
      table.set(name, set)
      return () => {
        if (el) set.delete(el)
      }
    },
    [name],
  )
}

// ランドマーク name の準備 prepare を、ref を付けた要素（いつも描かれている入れ物）に結ぶ ref（要素が外れたら表から除く）。
// prepare は、そのランドマークを指して意味の通る様子にし、戻す関数を返す（データは変えない。戻すのは自分が入れた値のままのときだけ）
export function useLandmarkPrepare<E extends HTMLElement>(
  name: string,
  prepare: () => () => void,
  shows?: string,
): (el: E | null) => void {
  const latest = useRef(prepare)
  latest.current = prepare
  const held = useRef<Preparer | null>(null)
  return useCallback(
    (el: E | null) => {
      if (held.current) preparers.get(name)?.delete(held.current)
      held.current = null
      if (!el) return
      const entry = { el, prepare: latest, shows }
      const set = preparers.get(name) ?? new Set<Preparer>()
      set.add(entry)
      preparers.set(name, set)
      held.current = entry
    },
    [name, shows],
  )
}

// ランドマーク name を見せる: 準備があれば、入れ物が窓の中で見えている 1 つの準備を呼ぶ（見えるまで少し待つ）。
// 今見えているランドマークを囲む入れ物に、見せたまま持つよう頼む（見えていても頼む。前のスポットが離したばかりの、閉じていくメニューの中に在るかもしれない）。
// 見えていなければ、描かれた全部を囲む入れ物に頼む（どれが見える所にあるかは入れ物が決める）。
// 離す関数を返す（keep なら、準備は戻さずに残す）
export function presentLandmark(name: string): (keep: boolean) => void {
  const seen = landmarkElement(name)
  const holds = (seen ? [seen] : [...(table.get(name) ?? [])].filter(el => el.isConnected)).map(holdAround)
  const restores: (() => void)[] = []
  let frame = 0
  const attempt = (left: number) => {
    const shown = [...(preparers.get(name) ?? [])].find(p => shownInWindow(p.el))
    if (shown) restores.push(shown.prepare.current())
    else if (left > 0) frame = requestAnimationFrame(() => attempt(left - 1))
  }
  attempt(WAIT_FRAMES)
  let released = false
  return keep => {
    if (released) return
    released = true
    cancelAnimationFrame(frame)
    for (const release of holds) release()
    if (!keep) for (const restore of restores) restore()
  }
}

// ランドマーク name の準備が出す物の、窓の中で今見えている要素（入れ物が見えている準備が、出す物のランドマークを添えていなければ null）
export function landmarkShownWith(name: string): HTMLElement | null {
  const shows = [...(preparers.get(name) ?? [])].find(p => shownInWindow(p.el))?.shows
  return shows === undefined ? null : landmarkElement(shows)
}

// ランドマーク name の、窓の中で今見えている要素（隠れている・大きさが無い・窓の外の物は選ばない。無ければ null）
export function landmarkElement(name: string): HTMLElement | null {
  return landmarkElements(name)[0] ?? null
}

// ランドマーク name の、窓の中で今見えている要素の全部（文書の順）
export function landmarkElements(name: string): readonly HTMLElement[] {
  return [...(table.get(name) ?? [])]
    .filter(shownInWindow)
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
}

function shownInWindow(el: HTMLElement): boolean {
  if (!el.isConnected || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false
  if (el.closest("[inert]")) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight
}
