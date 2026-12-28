// ソースのペインの写し（view/SourceMirror.tsx）の行の持ち方: 原文を行に分け、続く行をまとまりにして持つ。
// 原文が変わったら、変わっていない前と後ろのまとまりは同じ物を使い、変わった所のまとまりだけを作る（写しは、変わったまとまりだけを描き直す）。
// 原文の中の位置と行の番号は、前で字を書くとずれるので、まとまりには持たず、並びから数える（SourceLines）

export interface SourceChunk {
  id: number // 並びの中で 1 つだけの番号（描き直しの区別に使う）
  lines: readonly string[] // 1 行以上
}

const CHUNK_LINES = 100
// 変わった所がこれより短ければ、隣のまとまりと合わせる（短い原文だったときのまとまりは、そのまま残ることがある）
const MIN_LINES = 50

const holds = (lines: readonly string[], at: number, chunk: SourceChunk): boolean =>
  at >= 0 && at + chunk.lines.length <= lines.length && chunk.lines.every((line, i) => lines[at + i] === line)

// 原文 text のまとまりの並び（was は前の並び。初めてなら空）
export function sourceChunks(text: string, was: readonly SourceChunk[]): readonly SourceChunk[] {
  const lines = text.split("\n")
  let head = 0
  let from = 0
  for (let c = was[head]; c && holds(lines, from, c); c = was[++head]) from += c.lines.length
  let tail = was.length
  let to = lines.length
  for (let c = was[tail - 1]; c && tail > head; c = was[--tail - 1]) {
    const at = to - c.lines.length
    if (at < from || !holds(lines, at, c)) break
    to = at
  }
  // 変わった所が短ければ、隣のまとまりと合わせる（境目に行を足し続けても、短いまとまりが並ばない）
  if (from < to && to - from < MIN_LINES) {
    const before = was[head - 1]
    const after = was[tail]
    if (before) {
      head--
      from -= before.lines.length
    } else if (after) {
      tail++
      to += after.lines.length
    }
  }
  // 変わった所は、前のまとまりの id を順に使う（要素を作り直さず、中の変わった行だけを描き直す）
  const ids = was.slice(head, tail).map(c => c.id)
  let last = was.reduce((max, c) => Math.max(max, c.id), 0)
  const changed: SourceChunk[] = []
  while (from < to) {
    const rest = to - from
    const size = rest < CHUNK_LINES + MIN_LINES ? rest : CHUNK_LINES
    changed.push({ id: ids[changed.length] ?? ++last, lines: lines.slice(from, from + size) })
    from += size
  }
  return [...was.slice(0, head), ...changed, ...was.slice(tail)]
}

// まとまりの並びの中の行: 何番目のまとまりの、何番目の行か（どちらも 0 から）
export interface LineSpot {
  chunk: number
  line: number
}

// まとまりの並びの行を、原文の中の位置で引く表
export interface SourceLines {
  count: number // 行の数
  at(position: number): LineSpot & { offset: number } // 原文の位置のある行と、行の頭からの字数（行の終わりの改行の所は、その行の末尾）
}

// 小さい順の数の並び xs の中で、x 以下の最後の物の番目（xs の最初は x 以下）
function lastUpTo(xs: readonly number[], x: number): number {
  let low = 0
  let high = xs.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if ((xs[mid] ?? 0) <= x) low = mid
    else high = mid - 1
  }
  return low
}

export function sourceLinesOf(chunks: readonly SourceChunk[]): SourceLines {
  const starts: number[] = [] // 行ごとの、原文の中の始まりの位置
  const firsts: number[] = [] // まとまりごとの、最初の行の番目（0 から）
  let start = 0
  for (const chunk of chunks) {
    firsts.push(starts.length)
    for (const line of chunk.lines) {
      starts.push(start)
      start += line.length + 1
    }
  }
  return {
    count: starts.length,
    at: position => {
      const index = lastUpTo(starts, position)
      const chunk = lastUpTo(firsts, index)
      return { chunk, line: index - (firsts[chunk] ?? 0), offset: position - (starts[index] ?? 0) }
    },
  }
}

// 原文 text と、その行のまとまり・行を引く表
export interface HeldSource {
  text: string
  chunks: readonly SourceChunk[]
  lines: SourceLines
}
// 前のまとまり was から作る（変わっていないまとまりは同じ物を使う）
export function heldSourceOf(text: string, was: readonly SourceChunk[]): HeldSource {
  const chunks = sourceChunks(text, was)
  return { text, chunks, lines: sourceLinesOf(chunks) }
}
