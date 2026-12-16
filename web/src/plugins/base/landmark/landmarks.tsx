// ランドマークの表: matomezu 外観枠の物の要素を、ランドマークの名前（列挙 landmark の値の id）で引く。表はビューの中だけの物で、データに残さない。
// 同じ名前の物はいくつも描かれる（分けて並べたスクリーン・描いたまま隠したスクリーン）ので、引くときに、窓の中で今見えている 1 つを選ぶ。
// メニューなどの入れ物の中で隠れている物は、入れ物が Revealable の hold を実装していれば、presentLandmark で開いたままにして見せられる。
// ランドマークの準備: 描くプラグインは、そのランドマークを指して意味の通る様子にする関数（その画面を出す・物を選ぶ・メニューを開く。戻す関数を返す）を、
// いつも描かれている入れ物の要素に結んで登録できる（useLandmarkPrepare）。presentLandmark は、窓の中で入れ物が見えている 1 つの準備を呼ぶ。
// 準備が出す物（そのボタンが出す画面など）にもランドマークがあれば、その名前を準備に添えられる（landmarkShownWith で引き、ツアーはどちらも抜いて見せる）
import { useCallback, useRef } from "react"
import { holdAround } from "../stand/revealable"
import { screenMoving } from "./moving"
import { scrollKeeper } from "./scroll-to-see"

const table = new Map<string, Set<HTMLElement>>()

// 準備 1 つ: 結んだ入れ物の要素と、準備の関数（描き直しで替わっても付け直さない）
type Preparer = { el: HTMLElement; prepare: { current: () => () => void }; shows: string | undefined }
const preparers = new Map<string, Set<Preparer>>()
// 準備を呼ぶのを、入れ物が見えるまで待つ時間（ミリ秒）（ツアーが画面を替えた・ツアー用データを作った直後は、入れ物がまだ描かれておらず、準備も登録されていない）
const APPEAR_MS = 500
// 見えた入れ物が動いていたら、止まるまで待つ時間（ミリ秒。APPEAR_MS と合わせて、ツアーが吹き出しを待つ上限より短くする）と、
// 止まったと見る、続けて同じ所に在る描画の回数（滑り込む途中で測ると、開く所がずれる）
const MOVE_MS = 1000
const STILL_FRAMES = 4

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
// 入れ物がもう見えていて動いていなければ、準備はすぐ呼ぶ。そうでなければ、入れ物が見えて動き終えてから呼ぶ。
// 入れ物もランドマークも、スクロールの外にあれば、見える所へずらす（窓の大きさが変われば、ランドマークをずらし直す）。
// 離す関数 release（keep なら、準備とずらした所は戻さずに残す）と、準備を呼ぶのを待っている間か waiting を返す
export function presentLandmark(name: string): { release: (keep: boolean) => void; waiting: () => boolean } {
  const seen = landmarkElement(name)
  const holds = (seen ? [seen] : [...(table.get(name) ?? [])].filter(el => el.isConnected)).map(holdAround)
  const restores: (() => void)[] = []
  const scroll = scrollKeeper()
  let frame = 0
  let seeing = 0
  let waiting = true
  const shownNow = () => [...(preparers.get(name) ?? [])].find(p => shownInWindow(p.el))
  // 窓の中で見えている入れ物。無ければ、描かれて止まっている入れ物を見える所へずらして、もう 1 度探す
  const reach = () => {
    const now = shownNow()
    if (now) return now
    const p = [...(preparers.get(name) ?? [])].find(p => drawn(p.el) && !movingWith(p.el))
    if (p) scroll.see(p.el)
    return p && shownNow()
  }
  // 準備で並びが変わるので、ランドマークを見える所へずらすのをやり直す
  const prepare = (p: Preparer) => {
    waiting = false
    restores.push(p.prepare.current())
    seeAgain()
  }
  const settle = (until: number, still: number, was: string) => {
    const p = shownNow()
    const now = p ? boxKey(p.el) : ""
    const count = p && now === was && !movingWith(p.el) ? still + 1 : 0
    const late = performance.now() >= until
    if (p && (count >= STILL_FRAMES || late)) prepare(p)
    else if (!late) frame = requestAnimationFrame(() => settle(until, count, now))
    else waiting = false
  }
  const appear = (until: number) => {
    if (reach()) settle(performance.now() + MOVE_MS, 0, "")
    else if (performance.now() < until) frame = requestAnimationFrame(() => appear(until))
    else waiting = false
  }
  // ランドマークが描かれて動き終えるまで見て、見える所へずらす
  const seeLandmark = (until: number, still: number) => {
    const el = landmarkElement(name) ?? [...(table.get(name) ?? [])].find(drawn)
    const rests = el !== undefined && !movingWith(el)
    if (rests) scroll.see(el)
    if (still < STILL_FRAMES && performance.now() < until)
      seeing = requestAnimationFrame(() => seeLandmark(until, rests ? still + 1 : 0))
  }
  const seeAgain = () => {
    cancelAnimationFrame(seeing)
    seeLandmark(performance.now() + APPEAR_MS + MOVE_MS, 0)
  }
  const resized = () => {
    scroll.resized()
    seeAgain()
  }
  const first = reach()
  if (first && !movingWith(first.el)) prepare(first)
  else appear(performance.now() + APPEAR_MS)
  seeAgain()
  window.addEventListener("resize", resized)
  let released = false
  const release = (keep: boolean) => {
    if (released) return
    released = true
    cancelAnimationFrame(frame)
    cancelAnimationFrame(seeing)
    window.removeEventListener("resize", resized)
    for (const letGo of holds) letGo()
    if (keep) return
    scroll.restore()
    for (const restore of restores) restore()
  }
  return { release, waiting: () => !released && waiting && (preparers.get(name)?.size ?? 0) > 0 }
}

// 要素 el か、それを囲む物が動いているか
const movingWith = (el: HTMLElement) => screenMoving(moved => moved.contains(el))

const boxKey = (el: HTMLElement) => {
  const r = el.getBoundingClientRect()
  return `${r.left} ${r.top} ${r.width} ${r.height}`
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

// 隠れずに描かれているか（窓やスクロールの外にあってもよい）
function drawn(el: HTMLElement): boolean {
  if (!el.isConnected || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false
  if (el.closest("[inert]")) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

function shownInWindow(el: HTMLElement): boolean {
  if (!drawn(el)) return false
  const r = el.getBoundingClientRect()
  return r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight
}
