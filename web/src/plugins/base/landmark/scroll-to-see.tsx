// スクロールして見える所へずらす: 利用者がスクロールできる入れ物だけを、要素が収まるまで動かす（隠して切る入れ物は、閉じたパネルなどなので動かさない）

// 見える所の端と要素の間（抜いた所の枠が切れないゆとり）
const MARGIN = 12

// ずらした直後と数える時間（ミリ秒）
const JUST_MS = 100

let scrolledAt = Number.NEGATIVE_INFINITY

// 見える所へずらすか、元へ戻すかした直後か
export const scrolledJustNow = () => performance.now() - scrolledAt < JUST_MS

interface Place {
  left: number
  top: number
}

// 見える所へずらす係。ずらした入れ物ごとに、初めの位置 was と、ずらしたあとの位置 now を覚える。
// see は要素が見える所へずらす。resized は、窓の大きさが変わってブラウザが縮めた位置を、自分がずらした位置として覚え直す。
// restore は初めの位置へ戻す（利用者が動かした入れ物は、そのままにする）
export function scrollKeeper() {
  const moved = new Map<HTMLElement, { was: Place; now: Place }>()
  return {
    see(el: HTMLElement) {
      let seen: Box = el.getBoundingClientRect()
      for (let at: HTMLElement | null = el; at; at = at.parentElement) {
        const can = scrollsOf(at)
        if (at !== el && (can.x || can.y)) {
          const before = placeOf(at)
          const box = viewOf(at)
          const left = can.x ? shift(seen.left, seen.right, box.left, box.right) : 0
          const top = can.y ? shift(seen.top, seen.bottom, box.top, box.bottom) : 0
          if (left !== 0 || top !== 0) scrollTo(at, { left: before.left + left, top: before.top + top })
          const now = placeOf(at)
          if (!samePlace(before, now)) {
            const kept = moved.get(at)
            moved.set(at, { was: kept && samePlace(kept.now, before) ? kept.was : before, now })
          }
          // 外の入れ物には、ここで見えている分だけを見せてもらう
          seen = overlap(offset(seen, before.left - now.left, before.top - now.top), box)
        }
        // 窓に留めた物は、外の入れ物を動かしても動かない
        if (getComputedStyle(at).position === "fixed") return
      }
    },
    resized() {
      for (const [at, kept] of moved) {
        const now = placeOf(at)
        if (samePlace(now, clamped(at, kept.now))) moved.set(at, { ...kept, now })
      }
    },
    restore() {
      for (const [at, { was, now }] of [...moved].reverse()) if (samePlace(placeOf(at), now)) scrollTo(at, was)
      moved.clear()
    },
  }
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

const placeOf = (el: HTMLElement): Place => ({ left: el.scrollLeft, top: el.scrollTop })

// 位置 place を、今スクロールできる所までに縮めた位置
const clamped = (el: HTMLElement, place: Place): Place => ({
  left: Math.min(place.left, el.scrollWidth - el.clientWidth),
  top: Math.min(place.top, el.scrollHeight - el.clientHeight),
})

const samePlace = (a: Place, b: Place) => Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1

function scrollTo(el: HTMLElement, place: Place) {
  const before = placeOf(el)
  el.scrollTo({ ...place, behavior: "instant" })
  if (!samePlace(before, placeOf(el))) scrolledAt = performance.now()
}

const offset = (b: Box, x: number, y: number): Box => ({
  left: b.left + x,
  top: b.top + y,
  right: b.right + x,
  bottom: b.bottom + y,
})

// 要素の四角 a の、入れ物の見える所 b と重なる分（重ならなければ a のまま）
export function overlap(a: Box, b: Box): Box {
  const both = {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  }
  return both.left < both.right && both.top < both.bottom ? both : a
}

// 利用者が el を横 x・縦 y にスクロールできるか
function scrollsOf(el: HTMLElement): { x: boolean; y: boolean } {
  const root = el === document.scrollingElement
  const { overflowX, overflowY } = getComputedStyle(el)
  const can = (overflow: string) => overflow === "auto" || overflow === "scroll" || (root && overflow === "visible")
  return {
    x: el.scrollWidth > el.clientWidth && can(overflowX),
    y: el.scrollHeight > el.clientHeight && can(overflowY),
  }
}

// 入れ物 el の、中身が見える所（窓の座標）
function viewOf(el: HTMLElement) {
  if (el === document.scrollingElement) return { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
  const r = el.getBoundingClientRect()
  const left = r.left + el.clientLeft
  const top = r.top + el.clientTop
  return { left, top, right: left + el.clientWidth, bottom: top + el.clientHeight }
}

// 見える所 from〜to に、start〜end を収めるためにスクロールする量（収まっていれば 0。入りきらなければ、始まりを合わせる）
export function shift(start: number, end: number, from: number, to: number): number {
  if (start >= from && end <= to) return 0
  if (end - start + 2 * MARGIN >= to - from || start < from) return Math.round(start - from - MARGIN)
  return Math.round(end - to + MARGIN)
}
