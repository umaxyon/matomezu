// スパン: ページのフィールドの文字列（マークダウンの原文など）の中の、字の位置 [start, end) の所。アノテーションが結び付けられる（core/annotation.ts）。
// 位置は UTF-16 の位置で、サロゲートペアの途中で切らない。付けられるフィールドは、ページのタイプが annotations.texts で名乗る。
// 文字列が変わると、前と後の文字列の違い（行の違いの所ごとに求めた字の違い）でスパンを写す: 違いより前はそのまま、後ろは長さの差だけずらし、
// 違いに掛かった端は、違いの後の字を含める側へ動かす（範囲の字を置き換えたら、置き換えた字に付く）。境に足した字は含めない。字が全部消えたら無くなる（GONE）
import { z } from "zod"
import { hunksOf } from "./patch"

export const TextSpanSchema = z.strictObject({
  field: z.string().min(1), // スパンのあるページのフィールド
  start: z.number().int().min(0),
  end: z.number().int().min(0),
})
export type TextSpan = z.output<typeof TextSpanSchema>

// 写した先が無い（字が全部消えた）
export const GONE = "gone"

// 文字列の違い 1 つ: 前の文字列の [start, end) が、長さ length の字に替わった
interface TextChange {
  start: number
  end: number
  length: number
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff

// s の at が、サロゲートペアの 2 字目の前（ペアの途中）か
export const splitsPair = (s: string, at: number): boolean =>
  at > 0 && at < s.length && isLow(s.charCodeAt(at)) && isHigh(s.charCodeAt(at - 1))

// 字の違いを細かく求める上限（違いの字の数。超えたら、違いの行の所を前後の同じ字を除いた 1 つの違いにする）
const MOST_EDITS = 1000

// 文字列 a の [aFrom, aTo) が b の [bFrom, bTo) に替わったときの、字の違い（a の位置の順）。字はコードポイントで比べ、サロゲートペアの途中で切らない。
// 同じ字の並びが最長になる組（Myers の差分）の間を違いにし、違いの字が多すぎれば、前後の同じ字を除いた 1 つの違いにする
function charChanges(a: string, aFrom: number, aTo: number, b: string, bFrom: number, bTo: number): TextChange[] {
  const xs = Array.from(a.slice(aFrom, aTo))
  const ys = Array.from(b.slice(bFrom, bTo))
  const xAt = offsets(xs, aFrom)
  const yAt = offsets(ys, bFrom)
  const pairs = matchChars(xs, ys) ?? trimmedPairs(xs, ys)
  const out: TextChange[] = []
  let i = 0
  let j = 0
  for (const [x, y] of [...pairs, [xs.length, ys.length] as const]) {
    if (x > i || y > j) {
      const start = xAt[i] as number
      out.push({ start, end: xAt[x] as number, length: (yAt[y] as number) - (yAt[j] as number) })
    }
    i = x + 1
    j = y + 1
  }
  return out
}

// 違いの大きさ（消した字と足した字の多い方）
const sizeOf = (c: TextChange) => Math.max(c.end - c.start, c.length)

// 違いの並び changes を、スパン span から見てまとめた並び: 間の同じ字がスパンの中にあり、前と後のどちらの違いより長くなければ、2 つの違いを 1 つにする
// （「ここ」を「そこ」にしたのを、「そ」を足して「こ」を消したと読まず、字を置き換えたと読むため。スパンの外の同じ字は挟まないので、離れた 2 つの違いでスパンは広がらない）
function merged(changes: readonly TextChange[], span: TextSpan): TextChange[] {
  const out: TextChange[] = []
  for (const c of changes) {
    let next = c
    for (let last = out[out.length - 1]; last; last = out[out.length - 1]) {
      const gap = next.start - last.end
      if (last.end < span.start || next.start > span.end || gap > sizeOf(last) || gap > sizeOf(next)) break
      out.pop()
      next = { start: last.start, end: next.end, length: last.length + gap + next.length }
    }
    out.push(next)
  }
  return out
}

// 字の並び cs の、i 字目の頭の位置（from から。最後に終わりの位置）
function offsets(cs: readonly string[], from: number): number[] {
  const at = [from]
  for (const c of cs) at.push((at[at.length - 1] as number) + c.length)
  return at
}

// 前後の同じ字だけを組にした物（違いを 1 つにするとき）
function trimmedPairs(xs: readonly string[], ys: readonly string[]): (readonly [number, number])[] {
  const pairs: (readonly [number, number])[] = []
  let head = 0
  while (head < xs.length && head < ys.length && xs[head] === ys[head]) pairs.push([head, head++])
  let tail = 0
  while (tail < xs.length - head && tail < ys.length - head && xs[xs.length - 1 - tail] === ys[ys.length - 1 - tail])
    tail++
  for (let t = tail; t > 0; t--) pairs.push([xs.length - t, ys.length - t])
  return pairs
}

// 2 つの字の並びの、同じ字の組（xs の位置 → ys の位置の順。同じ字の並びが最長になる組。Myers の差分）。違いの字が MOST_EDITS を超えれば null
function matchChars(xs: readonly string[], ys: readonly string[]): (readonly [number, number])[] | null {
  const n = xs.length
  const m = ys.length
  // trace[d] は、d 回の違いのあとに、対角 k ごとに届いた xs の位置（k は -d..d。添え字は k + d）
  const trace: number[][] = []
  let v: number[] = [0]
  let found = -1
  for (let d = 0; d <= Math.min(n + m, MOST_EDITS); d++) {
    const next: number[] = new Array(2 * d + 1)
    const prev = (k: number) => (k >= -(d - 1) && k <= d - 1 ? (v[k + d - 1] as number) : -1)
    for (let k = -d; k <= d; k += 2) {
      let x = d === 0 ? 0 : k === -d || (k !== d && prev(k - 1) < prev(k + 1)) ? prev(k + 1) : prev(k - 1) + 1
      let y = x - k
      while (x < n && y < m && xs[x] === ys[y]) {
        x++
        y++
      }
      next[k + d] = x
      if (x >= n && y >= m) found = d
    }
    trace.push(next)
    v = next
    if (found >= 0) break
  }
  if (found < 0) return null
  // 終わりから戻って、対角に進んだ所を組にする
  const pairs: (readonly [number, number])[] = []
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

// 行の頭の字の位置（行 i の頭は heads[i]。最後に全体の長さ）
function lineHeads(lines: readonly string[]): number[] {
  const heads = [0]
  for (const line of lines) heads.push((heads[heads.length - 1] as number) + line.length + 1)
  return heads
}

// 文字列 before を after にする違い（前の文字列の位置の順。重ならない）: 行の違いの所ごとに、字の違いを求める
export function textChanges(before: string, after: string): readonly TextChange[] {
  if (before === after) return []
  const from = before.split("\n")
  const to = after.split("\n")
  const fromHeads = lineHeads(from)
  const toHeads = lineHeads(to)
  const changes: TextChange[] = []
  // 違いの行の所: 前の文字列の [start 行, end 行) と、後の文字列の行。行の違いは、改行も含めて字の所にして詰める
  let shift = 0 // 後の文字列の行番号 - 前の文字列の行番号（違いより前で）
  for (const h of hunksOf(from, to)) {
    const toStart = h.start + shift
    const toEnd = toStart + h.lines.length
    shift += h.lines.length - (h.end - h.start)
    const aFrom = Math.min(fromHeads[h.start] as number, before.length)
    const aTo = Math.min(fromHeads[h.end] as number, before.length)
    const bFrom = Math.min(toHeads[toStart] as number, after.length)
    const bTo = Math.min(toHeads[toEnd] as number, after.length)
    changes.push(...charChanges(before, aFrom, aTo, after, bFrom, bTo))
  }
  return changes
}

// 前の文字列の位置 at を、違い changes の後へ写す。side は、at がスパンの頭か終わりか（違いに掛かれば、頭は違いの頭へ、終わりは違いの後の字の終わりへ。
// 境に足した字は含めない: 頭の所に足した字の後ろへ、終わりの所に足した字の前に）
function follow(at: number, changes: readonly TextChange[], side: "start" | "end"): number {
  let delta = 0
  for (const c of changes) {
    const grown = c.length - (c.end - c.start)
    if (side === "start") {
      if (c.end <= at) delta += grown
      else if (c.start < at) return c.start + delta
      else break
    } else {
      if (c.start >= at) break
      if (c.end <= at) delta += grown
      else return c.start + delta + c.length
    }
  }
  return at + delta
}

// スパン span を、文字列の違い changes の後へ写す（字が全部消えたら GONE）
export function followSpan(span: TextSpan, changes: readonly TextChange[]): TextSpan | typeof GONE {
  if (changes.length === 0) return span
  const near = merged(changes, span)
  const start = follow(span.start, near, "start")
  const end = follow(span.end, near, "end")
  if (end <= start) return GONE
  return start === span.start && end === span.end ? span : { ...span, start, end }
}

// スパンが文字列 text の中の、空でない所で、サロゲートペアの途中で切れていないか
export const spanFits = (span: TextSpan, text: string): boolean =>
  span.start < span.end && span.end <= text.length && !splitsPair(text, span.start) && !splitsPair(text, span.end)
