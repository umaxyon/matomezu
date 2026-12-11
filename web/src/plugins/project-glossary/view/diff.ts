// 2 つの文の違い: 語に割って、前の文 before と後の文 after のそれぞれの変わった所を答える（画面だけで使う。常駐のエンジンには Intl.Segmenter が無い）

// 変わった所の始めと終わり（文の中の位置。終わりは含まない）
export type Span = readonly [start: number, end: number]

// 照らす語の組の上限。超えたら、前後の同じ所を除いた残りを 1 つの変わった所とする
const PAIRS_MAX = 1_000_000

const wordsOf = (text: string) =>
  [...new Intl.Segmenter("ja", { granularity: "word" }).segment(text)].map(s => ({ text: s.segment, at: s.index }))
type Word = ReturnType<typeof wordsOf>[number]

// 変わった語を、続く物は 1 つにつなぐ
function spansOf(words: readonly Word[]): Span[] {
  const spans: Span[] = []
  for (const w of words) {
    const last = spans.at(-1)
    const end = w.at + w.text.length
    if (last && last[1] === w.at) spans[spans.length - 1] = [last[0], end]
    else spans.push([w.at, end])
  }
  return spans
}

export function changedSpans(before: string, after: string): { before: Span[]; after: Span[] } {
  let a = wordsOf(before)
  let b = wordsOf(after)
  const short = Math.min(a.length, b.length)
  let head = 0
  while (head < short && a[head]?.text === b[head]?.text) head++
  let tail = 0
  while (tail < short - head && a.at(-1 - tail)?.text === b.at(-1 - tail)?.text) tail++
  a = a.slice(head, a.length - tail)
  b = b.slice(head, b.length - tail)
  if (a.length * b.length > PAIRS_MAX) return { before: spansOf(a), after: spansOf(b) }
  // same[i][j] は、a の i 番目からと b の j 番目からの、共に並ぶ語の一番多い数
  const same = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  const at = (i: number, j: number) => same[i]?.[j] ?? 0
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (same[i] as number[])[j] = a[i]?.text === b[j]?.text ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
  const gone: Word[] = []
  const come: Word[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const x = a[i]
    const y = b[j]
    if (x && y && x.text === y.text) {
      i++
      j++
    } else if (x && (!y || at(i + 1, j) >= at(i, j + 1))) {
      gone.push(x)
      i++
    } else if (y) {
      come.push(y)
      j++
    }
  }
  return { before: spansOf(gone), after: spansOf(come) }
}
