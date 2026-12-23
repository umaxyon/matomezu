// 処理バー（ライフラインが処理をしている間を示す縦の棒）を、並べた矢印から決める。データには持たない。
// 呼び出しから対の返事までを 1 本にする。対は、返事の相手へ向けてまだ返していない呼び出しのうち、いちばん後の物。分岐は区切りごとに同じ所から始め、
// どの区切りで返しても、いちばん下の返事までにする。対の返事が無い呼び出しは、次に同じ相手から呼ばれる手前までの、自分が送る最後の矢印まで
// （送らなければ短い棒）。自分への呼び出しで対の返事が無ければ、いつも短い棒。
// 棒の出ているライフラインで次の棒が始まれば、右へずらして重ねる（level）
import type { Rect } from "../../../plugin-api"
import { holdersOf, isArrow, type Step } from "./steps"

export const BAR_W = 10
export const BAR_SHIFT = 5 // 重ねた棒を右へずらす長さ
export const SHORT_BAR = 18 // 返事の無い呼び出しの、短い棒の長さ

export interface Bar {
  step: string // 始まりの呼び出しの id
  lifeline: string
  top: number
  bottom: number
  level: number // 重なりの何段目か（0 が一番下）
}

// 棒 b の四角（cx はそのライフラインの縦の線の位置）
export const barRect = (b: Bar, cx: number): Rect => ({
  x: cx - BAR_W / 2 + b.level * BAR_SHIFT,
  y: b.top,
  w: BAR_W,
  h: b.bottom - b.top,
})

interface Open {
  step: string
  from: string
  to: string
  y: number
}

// ys は矢印の id から、棒の始まり・終わりになる高さ（自分への矢印は、戻った先の高さ）
export function barsOf(steps: readonly Step[], ys: ReadonlyMap<string, number>): Bar[] {
  const calls: Open[] = []
  const sends: { from: string; y: number }[] = []
  const ends = new Map<string, number>() // 呼び出しの id → 対の返事の高さ
  const yOf = (id: string) => ys.get(id) ?? 0

  // open はまだ返していない呼び出し（古い順）。steps を進めたあとの open を返す
  const walk = (list: readonly Step[], open: readonly Open[]): readonly Open[] => {
    let now = open
    for (const s of list) {
      if (isArrow(s)) {
        const y = yOf(s.id)
        if (s.kind === "call") {
          const call = { step: s.id, from: s.from, to: s.to, y }
          calls.push(call)
          now = [...now, call]
        } else {
          const pair = now.filter(c => c.to === s.from && c.from === s.to).at(-1)
          if (pair) {
            ends.set(pair.step, Math.max(ends.get(pair.step) ?? 0, y))
            now = now.filter(c => c !== pair)
          }
        }
        if (s.from !== s.to) sends.push({ from: s.from, y })
      } else if (s.kind === "alt") {
        const entry = now
        const after = s.sections.map(x => new Set(walk(x.steps, entry)))
        now = entry.filter(c => after.every(a => a.has(c)))
      } else for (const h of holdersOf(s)) now = walk(h.steps, now)
    }
    return now
  }
  walk(steps, [])

  const endOf = (c: Open): number => {
    const paired = ends.get(c.step)
    if (paired !== undefined) return paired
    if (c.from === c.to) return c.y + SHORT_BAR
    const next = Math.min(...calls.filter(o => o.y > c.y && o.from === c.from && o.to === c.to).map(o => o.y))
    const last = Math.max(...sends.filter(o => o.from === c.to && o.y > c.y && o.y < next).map(o => o.y))
    return Number.isFinite(last) ? last : c.y + SHORT_BAR
  }
  const bars: Bar[] = []
  for (const c of [...calls].sort((a, b) => a.y - b.y)) {
    const under = bars.filter(b => b.lifeline === c.to && b.top < c.y && b.bottom > c.y)
    const level = under.length === 0 ? 0 : Math.max(...under.map(b => b.level)) + 1
    bars.push({ step: c.step, lifeline: c.to, top: c.y, bottom: endOf(c), level })
  }
  return bars
}

// ライフライン lifeline の高さ y での、棒の左右の端（真ん中の線からの長さ。棒が無ければ 0）
export function barEdges(bars: readonly Bar[], lifeline: string, y: number): { left: number; right: number } {
  const here = bars.filter(b => b.lifeline === lifeline && b.top <= y && b.bottom >= y)
  if (here.length === 0) return { left: 0, right: 0 }
  return { left: BAR_W / 2, right: BAR_W / 2 + BAR_SHIFT * Math.max(...here.map(b => b.level)) }
}
