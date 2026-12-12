// フローチャートの並べ方の候補と選び方: alignFlow は形から出る線の順で「どの子を下へ続けるか」「枝をどの列に置くか」を決めるので、
// 線が 2 本以上出る形（分岐など）ごとに、alignFlow に渡す線の順を入れ替えた物を候補にし、base の pickLeastTangled で選ぶ（ページの線の並びは変えない）。
// 候補は、組み合わせが点数を付ける回数の上限 limit 以下なら全部。超えるなら、今の順から始め、形をページの順に 1 つずつ、ほかの形の順を止めて選び直し、
// 1 回り何も替わらなければ止める（替えるのは base の比べ方で良くなるときだけなので、今より悪くならない）。
// 並べた位置が同じ候補は 1 度だけ点数を付け、点数を付ける回数は limit まで（超えた候補は見ない）
import { pickLeastTangled, type TangleScore } from "../../base"
import type { FlowLink } from "./align"

// 形 1 つの線の順の候補の上限（元の順が先）
const ORDERS_LIMIT = 24

// 並べた結果: 見分け（並べた位置が同じなら同じ）と、点数（呼んだときに測る）
export interface Laid {
  key: string
  score: () => TangleScore
}

// xs の並べ替え（元の順が先。ORDERS_LIMIT まで）
function orders<T>(xs: readonly T[]): T[][] {
  const out: T[][] = []
  const go = (rest: readonly T[], acc: readonly T[]) => {
    if (out.length >= ORDERS_LIMIT) return
    if (rest.length === 0) out.push([...acc])
    rest.forEach((x, i) => {
      go([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, x])
    })
  }
  go(xs, [])
  return out
}

// 線 links（まとまり 1 つ分）の、形から出る線の順を選んだ並び。lay はその並びで並べた結果、limit は点数を付ける回数の上限
export function chooseLinkOrder<L extends FlowLink>(
  links: readonly L[],
  lay: (links: readonly L[]) => Laid,
  limit: number,
): readonly L[] {
  const out = (l: L) => l.from !== l.to
  const forks = [...new Set(links.filter(out).map(l => l.from))]
    .map(from => ({ from, orders: orders(links.filter(l => out(l) && l.from === from)) }))
    .filter(f => f.orders.length > 1)
  if (forks.length === 0 || limit < 2) return links

  // 形ごとの順の番号の組 pick の線の並び（どれも 0 なら元の並び）。形から出る線の置き場はそのまま、中身だけ入れ替える
  const linksOf = (pick: readonly number[]): readonly L[] => {
    if (pick.every(k => k === 0)) return links
    const order = new Map(forks.map((f, i) => [f.from, f.orders[pick[i] as number] as L[]]))
    const used = new Map<string, number>()
    return links.map(l => {
      const o = out(l) ? order.get(l.from) : undefined
      if (!o) return l
      const k = used.get(l.from) ?? 0
      used.set(l.from, k + 1)
      return o[k] as L
    })
  }

  const scores = new Map<string, TangleScore>()
  let scored = 0
  // 番号の組の候補 picks（先頭は今の組）から選んだ組。並べた位置が同じ候補は先の物だけ見る
  const choose = (picks: readonly (readonly number[])[]): readonly number[] => {
    const seen = new Set<string>()
    const found: { pick: readonly number[]; score: TangleScore }[] = []
    for (const pick of picks) {
      const laid = lay(linksOf(pick))
      if (seen.has(laid.key)) continue
      seen.add(laid.key)
      let score = scores.get(laid.key)
      if (!score) {
        if (scored >= limit) continue
        scored++
        score = laid.score()
        scores.set(laid.key, score)
      }
      found.push({ pick, score })
    }
    const [first, ...rest] = found
    return first ? pickLeastTangled([first, ...rest], f => f.score).pick : (picks[0] as readonly number[])
  }

  const none = forks.map(() => 0)
  const total = forks.reduce((n, f) => n * f.orders.length, 1)
  if (total <= limit) {
    // 全部の組（今の組が先）
    const all: number[][] = [[]]
    for (const f of forks) all.splice(0, all.length, ...all.flatMap(p => f.orders.map((_, k) => [...p, k])))
    return linksOf(choose(all))
  }
  let now: readonly number[] = none
  for (let changed = true; changed && scored < limit; ) {
    changed = false
    forks.forEach((f, i) => {
      const others = f.orders.map((_, k) => now.map((v, j) => (j === i ? k : v))).filter(p => p[i] !== now[i])
      const next = choose([now, ...others])
      if (next !== now) {
        now = next
        changed = true
      }
    })
  }
  return linksOf(now)
}
