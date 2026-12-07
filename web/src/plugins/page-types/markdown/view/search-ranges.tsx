// 検索の当たり（原文の [start, end)）から、ソースのペインの上の Range を作る（base の検索が光らせる。base/search/highlights.tsx）。
// ソースのペインは、見えない写しの行（data-line-start に行の頭の位置）の中の字を数えて引く。描いた文書の上の Range は base の renderedRanges

type Spot = { node: Node; offset: number }

// 写しの中の、原文の位置 at の所
function mirrorSpot(lines: readonly HTMLElement[], at: number): Spot | null {
  let line: HTMLElement | undefined
  for (const l of lines) {
    if (Number(l.dataset.lineStart) <= at) line = l
    else break
  }
  if (!line) return null
  let left = at - Number(line.dataset.lineStart)
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
  let last: Text | null = null
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.data === "​") continue
    if (left <= n.data.length) return { node: n, offset: left }
    left -= n.data.length
    last = n
  }
  return last ? { node: last, offset: last.data.length } : { node: line, offset: 0 }
}

// ソースのペインの写し mirror の上の、当たり hits の Range
export function mirrorRanges(mirror: HTMLElement | null, hits: readonly { start: number; end: number }[]): Range[] {
  if (!mirror || hits.length === 0) return []
  const lines = [...mirror.querySelectorAll<HTMLElement>("[data-line-start]")]
  return hits.flatMap(hit => {
    const [from, to] = [mirrorSpot(lines, hit.start), mirrorSpot(lines, hit.end)]
    if (!from || !to) return []
    const range = document.createRange()
    range.setStart(from.node, from.offset)
    range.setEnd(to.node, to.offset)
    return [range]
  })
}

// スクロールするペイン pane の中で、range が見えるように縦にスクロールする（見えていれば動かさない。上下に少し余白を残す）
export function scrollToRange(pane: HTMLElement | null, range: Range | undefined): void {
  if (!pane || !range) return
  const box = pane.getBoundingClientRect()
  const r = range.getBoundingClientRect()
  const margin = 32
  if (r.top < box.top + margin) pane.scrollTop -= box.top + margin - r.top
  else if (r.bottom > box.bottom - margin) pane.scrollTop += r.bottom - (box.bottom - margin)
}
