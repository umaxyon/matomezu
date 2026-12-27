// 2 つの行（字）の並びの同じ物を組にする: 行の違い（hunksOf。文の混ぜ合わせ・元に戻す）と、字の違い（core/text-span.ts）の元。
// 常駐の engine（goja）は繰り返しが遅いので、長い並びでは仕事の量に上限を持つ

// 行の違い 1 つ: from の start 行目から end 行目の前までを、lines に替える
export interface TextHunk {
  start: number
  end: number
  lines: readonly string[]
}

// 組: 前の並びの位置と、後の並びの位置
type Pair = readonly [number, number]

// 残りの仕事の量（比べる回数）。使った分だけ減り、無くなったら求めるのをやめる
interface Work {
  left: number
}

// 1 回の matchLines の仕事の量の上限（表なら升の数）
const MOST_WORK = 500_000

// 2 つの並び a と b の、比べる所: a の [aFrom, aTo) と b の [bFrom, bTo)
interface LineRange {
  aFrom: number
  aTo: number
  bFrom: number
  bTo: number
}

export interface LineMatch {
  pairs: ReadonlyMap<number, number> // 同じ行の組（a の行番号 → b の行番号）
  unknown: readonly LineRange[] // 仕事の量の上限で求めなかった所（同じ行が在っても pairs に無い）
}

const cellsOf = (r: LineRange) => (r.aTo - r.aFrom) * (r.bTo - r.bFrom)
const wholeOf = (a: readonly string[], b: readonly string[]): LineRange => ({
  aFrom: 0,
  aTo: a.length,
  bFrom: 0,
  bTo: b.length,
})

// 2 つの行の並びの、同じ行の組（共通の部分列が最長になる組。前と後ろの同じ行は先に除く）。
// 残りの表が MOST_WORK を超えれば、どちらにも 1 度だけ在る行で区切り、間ごとに求める（最長とは限らない）。間は小さい順に、合わせて MOST_WORK まで求める
export function matchLines(a: readonly string[], b: readonly string[]): LineMatch {
  const pairs = new Map<number, number>()
  const rest = matchEnds(a, b, wholeOf(a, b), pairs)
  if (cellsOf(rest) <= MOST_WORK) {
    matchByTable(a, b, rest, pairs)
    return { pairs, unknown: [] }
  }
  const gaps: LineRange[] = []
  let { aFrom, bFrom } = rest
  for (const [aTo, bTo] of [...uniquePairs(a, b, rest), [rest.aTo, rest.bTo] as const]) {
    gaps.push(matchEnds(a, b, { aFrom, aTo, bFrom, bTo }, pairs))
    if (aTo < rest.aTo) pairs.set(aTo, bTo)
    aFrom = aTo + 1
    bFrom = bTo + 1
  }
  const work: Work = { left: MOST_WORK }
  const unknown: LineRange[] = []
  for (const gap of gaps.filter(g => cellsOf(g) > 0).sort((x, y) => cellsOf(x) - cellsOf(y))) {
    // 向かいに同じ字の行が無い行は、組にならないので先に除く
    const xs = sharedLines(a, gap.aFrom, gap.aTo, new Set(b.slice(gap.bFrom, gap.bTo)))
    const ys = sharedLines(b, gap.bFrom, gap.bTo, new Set(a.slice(gap.aFrom, gap.aTo)))
    const found = matchByEdits(xs.lines, ys.lines, Number.POSITIVE_INFINITY, work)
    if (found) for (const [x, y] of found) pairs.set(xs.at[x] as number, ys.at[y] as number)
    else unknown.push(gap)
  }
  return { pairs, unknown }
}

// 行の並びの [from, to) のうち、others に在る行と、その行番号
function sharedLines(lines: readonly string[], from: number, to: number, others: ReadonlySet<string>) {
  const at: number[] = []
  for (let i = from; i < to; i++) if (others.has(lines[i] as string)) at.push(i)
  return { at, lines: at.map(i => lines[i] as string) }
}

// 組の並び（前の位置の順）
const sorted = (pairs: ReadonlyMap<number, number>): Pair[] => [...pairs].sort(([x], [y]) => x - y)

// 前後の同じ物だけを組にした並び
export function endPairs(a: readonly string[], b: readonly string[]): Pair[] {
  const pairs = new Map<number, number>()
  matchEnds(a, b, wholeOf(a, b), pairs)
  return sorted(pairs)
}

// r の前と後ろの同じ行を pairs に足し、残りを返す
function matchEnds(a: readonly string[], b: readonly string[], r: LineRange, pairs: Map<number, number>): LineRange {
  let { aFrom, aTo, bFrom, bTo } = r
  while (aFrom < aTo && bFrom < bTo && a[aFrom] === b[bFrom]) pairs.set(aFrom++, bFrom++)
  while (aFrom < aTo && bFrom < bTo && a[aTo - 1] === b[bTo - 1]) pairs.set(--aTo, --bTo)
  return { aFrom, aTo, bFrom, bTo }
}

// r の中の、共通の部分列が最長になる組を、表で求めて pairs に足す
function matchByTable(a: readonly string[], b: readonly string[], r: LineRange, pairs: Map<number, number>): void {
  const n = r.aTo - r.aFrom
  const m = r.bTo - r.bFrom
  if (n === 0 || m === 0) return
  const same = (i: number, j: number) => a[r.aFrom + i] === b[r.bFrom + j]
  // len の i * w + j は、a の i 行目・b の j 行目から後ろの、共通の部分列の長さ
  const w = m + 1
  const len = new Uint32Array((n + 1) * w)
  const at = (i: number, j: number) => len[i * w + j] as number
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      len[i * w + j] = same(i, j) ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (same(i, j)) pairs.set(r.aFrom + i++, r.bFrom + j++)
    else if (at(i + 1, j) >= at(i, j + 1)) i++
    else j++
  }
}

// r の中で a にも b にも 1 度だけ在る行の組のうち、どちらでも順が同じになる最長の並び（行番号の順）
function uniquePairs(a: readonly string[], b: readonly string[], r: LineRange): Pair[] {
  const inA = onceIn(a, r.aFrom, r.aTo)
  const inB = onceIn(b, r.bFrom, r.bTo)
  type Step = { pair: Pair; prev: Step | undefined }
  // ends[k] は、長さ k + 1 の並びのうち、b の行番号が一番小さく終わる物
  const ends: Step[] = []
  for (const [line, x] of inA) {
    const y = inB.get(line)
    if (x === undefined || y === undefined) continue
    let lo = 0
    let hi = ends.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if ((ends[mid] as Step).pair[1] < y) lo = mid + 1
      else hi = mid
    }
    ends[lo] = { pair: [x, y], prev: ends[lo - 1] }
  }
  const out: Pair[] = []
  for (let s = ends[ends.length - 1]; s; s = s.prev) out.push(s.pair)
  return out.reverse()
}

// 行の並びの [from, to) の行 → 行番号（2 度以上在る行は undefined。初めに出た順）
function onceIn(lines: readonly string[], from: number, to: number): Map<string, number | undefined> {
  const at = new Map<string, number | undefined>()
  for (let i = from; i < to; i++) {
    const line = lines[i] as string
    at.set(line, at.has(line) ? undefined : i)
  }
  return at
}

// 2 つの並びの、同じ物の組（xs の位置の順。共通の部分列が最長になる組。Myers の差分）。違いの数が mostEdits を超えるか、work が無くなれば null
export function matchByEdits(
  xs: readonly string[],
  ys: readonly string[],
  mostEdits: number,
  work: Work = { left: Number.POSITIVE_INFINITY },
): Pair[] | null {
  const n = xs.length
  const m = ys.length
  // trace[d] は、d 回の違いのあとに、対角 k ごとに届いた xs の位置（k は -d..d。添え字は k + d）
  const trace: number[][] = []
  let v: number[] = [0]
  let found = -1
  for (let d = 0; d <= Math.min(n + m, mostEdits); d++) {
    const next: number[] = new Array(2 * d + 1)
    const prev = (k: number) => (k >= -(d - 1) && k <= d - 1 ? (v[k + d - 1] as number) : -1)
    for (let k = -d; k <= d; k += 2) {
      if (work.left <= 0) return null
      let x = d === 0 ? 0 : k === -d || (k !== d && prev(k - 1) < prev(k + 1)) ? prev(k + 1) : prev(k - 1) + 1
      let y = x - k
      const from = x
      while (x < n && y < m && xs[x] === ys[y]) {
        x++
        y++
      }
      work.left -= 1 + x - from
      next[k + d] = x
      if (x >= n && y >= m) found = d
    }
    trace.push(next)
    v = next
    if (found >= 0) break
  }
  if (found < 0) return null
  // 終わりから戻って、対角に進んだ所を組にする
  const pairs: Pair[] = []
  let x = n
  let y = m
  for (let d = found; d > 0; d--) {
    const before = trace[d - 1] as number[]
    const at = (k: number) => (k >= -(d - 1) && k <= d - 1 ? (before[k + d - 1] as number) : -1)
    const k = x - y
    const pk = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const px = at(pk)
    const py = px - pk
    const sx = pk === k + 1 ? px : px + 1 // 違い 1 つのあとの所（下へは x そのまま、右へは x + 1）
    const sy = sx - k
    while (x > sx && y > sy) pairs.push([--x, --y])
    x = px
    y = py
  }
  while (x > 0 && y > 0) pairs.push([--x, --y])
  return pairs.reverse()
}

// 行の並び from を to にする行の違い（from の行番号の順）
export function hunksOf(from: readonly string[], to: readonly string[]): TextHunk[] {
  const hunks: TextHunk[] = []
  let i = 0
  let j = 0
  for (const [a, b] of [...sorted(matchLines(from, to).pairs), [from.length, to.length] as const]) {
    if (a > i || b > j) hunks.push({ start: i, end: a, lines: to.slice(j, b) })
    i = a + 1
    j = b + 1
  }
  return hunks
}

// a にだけ在る行と b にだけ在る行（行番号）。求めなかった所の行は、同じ字の行が向かいの所に在れば、どちらにも在るとみなす
export function onlyIn(a: readonly string[], b: readonly string[]): { inA: Set<number>; inB: Set<number> } {
  const { pairs, unknown } = matchLines(a, b)
  const paired = new Set(pairs.values())
  const inA = new Set([...a.keys()].filter(i => !pairs.has(i)))
  const inB = new Set([...b.keys()].filter(j => !paired.has(j)))
  for (const r of unknown) {
    const textsA = new Set(a.slice(r.aFrom, r.aTo))
    const textsB = new Set(b.slice(r.bFrom, r.bTo))
    for (let i = r.aFrom; i < r.aTo; i++) if (textsB.has(a[i] as string)) inA.delete(i)
    for (let j = r.bFrom; j < r.bTo; j++) if (textsA.has(b[j] as string)) inB.delete(j)
  }
  return { inA, inB }
}
