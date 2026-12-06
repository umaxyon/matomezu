// 検索の当たり（原文の [start, end)）から、描いた要素の上の Range を作る（base の検索が光らせる。base/search/highlights.tsx）。
// ソースのペインは、見えない写しの行（data-line-start に行の頭の位置）の中の字を数えて引く。
// 描いた文書は、字を見える字と原文の対応ごとに割った要素（data-markdown-at に原文の頭、置き換えなら data-markdown-end に終わり）を引く。置き換え（エスケープ・文字参照など）は少しでもかかればまるごと光らせ、
// どの字にも当たらない当たり（記号だけ・画像など）はいちばん外のブロックごと光らせる
import { type MarkdownBlock, type MarkdownRun, NO_PART, sourceOffsetOf, visiblePartOf } from "../../../base"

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

// 要素 el の中の字の、頭から at 字目の所（絵で描く字は箱の中の字の並びに分かれるので、中の字を順に数える）
function textSpot(el: HTMLElement, at: number): Spot | null {
  let left = at
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let last: Text | null = null
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (left <= n.data.length) return { node: n, offset: left }
    left -= n.data.length
    last = n
  }
  return last ? { node: last, offset: last.data.length } : null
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

// 描いた文書 root の上の、当たり hits の Range（blocks は描いた文書のいちばん外のブロック。並びの順に data-markdown-block の要素に当たる）
export function renderedRanges(
  root: HTMLElement | null,
  blocks: readonly MarkdownBlock[],
  hits: readonly { start: number; end: number }[],
): Range[] {
  if (!root || hits.length === 0) return []
  const tops = [...root.querySelectorAll<HTMLElement>("[data-markdown-block]")]
  const texts = renderedTexts(root, blocks, tops)
  return hits.flatMap(hit => {
    const inText = texts.flatMap(t => {
      const part = visiblePartOf(t.run, hit.start, hit.end)
      if (part === NO_PART || part.from >= part.to) return []
      const [head, tail] = [textSpot(t.el, part.from), textSpot(t.el, part.to)]
      if (!head || !tail) return []
      const range = document.createRange()
      range.setStart(head.node, head.offset)
      range.setEnd(tail.node, tail.offset)
      return [range]
    })
    if (inText.length > 0) return inText
    const i = blocks.findIndex(b => b.range.start <= hit.start && hit.start < b.range.end)
    const el = i >= 0 ? tops[i] : undefined
    if (!el) return []
    const range = document.createRange()
    range.selectNodeContents(el)
    return [range]
  })
}

// 描いた文書の、見える字と原文の対応ごとの要素（文書の順）: 要素と、その字の対応（at は 0）
type RenderedText = { el: HTMLElement; run: MarkdownRun }

// 描いた文書 root の、見える字と原文の対応ごとの要素（tops は data-markdown-block の要素の並び）
function renderedTexts(
  root: HTMLElement,
  blocks: readonly MarkdownBlock[],
  tops: readonly HTMLElement[],
): RenderedText[] {
  // 中身が同じブロックは描き直さないので、その中の data-markdown-at と data-markdown-block は描いたときの位置のまま。今のブロックの頭との差で直す（脚注は毎回描くのでそのまま）
  const shiftOf = (el: HTMLElement) => {
    const i = tops.findIndex(top => top.contains(el))
    const top = tops[i]
    return top ? (blocks[i]?.range.start ?? 0) - Number(top.dataset.markdownBlock) : 0
  }
  return [...root.querySelectorAll<HTMLElement>("[data-markdown-at]")].map(el => {
    const [start, length, shift] = [Number(el.dataset.markdownAt), el.textContent?.length ?? 0, shiftOf(el)]
    const end = el.dataset.markdownEnd === undefined ? start + length : Number(el.dataset.markdownEnd)
    return { el, run: { at: 0, length, range: { start: start + shift, end: end + shift } } }
  })
}

// 描いた文書 root の上の Range range の字の、原文の [start, end)（字に当たらなければ null）。
// 端が字の外（記号・画像など）にあれば、頭はその後ろの最初の字の頭へ、終わりはその前の最後の字の終わりへ寄せる。置き換え（エスケープ・文字参照など）の中の端は、頭は頭へ、終わりは終わりへ寄せる
export function renderedSpan(
  root: HTMLElement,
  blocks: readonly MarkdownBlock[],
  range: Range,
): { start: number; end: number } | null {
  const tops = [...root.querySelectorAll<HTMLElement>("[data-markdown-block]")]
  const texts = renderedTexts(root, blocks, tops)
  const start = sourceAt(texts, range.startContainer, range.startOffset, "start")
  const end = sourceAt(texts, range.endContainer, range.endOffset, "end")
  return start !== null && end !== null && start < end ? { start, end } : null
}

// 描いた文書の点（node の offset）の、原文の位置。side は、範囲の頭か終わりか（字の外なら、頭は後ろへ、終わりは前へ寄せる）
function sourceAt(texts: readonly RenderedText[], node: Node, offset: number, side: "start" | "end"): number | null {
  const point = document.createRange()
  point.setStart(node, offset)
  for (const t of texts) {
    if (t.el.contains(node)) {
      const head = document.createRange()
      head.selectNodeContents(t.el)
      head.setEnd(node, offset)
      return sourceOffsetOf(t.run, head.toString().length, side)
    }
  }
  const whole = (t: RenderedText) => {
    const r = document.createRange()
    r.selectNodeContents(t.el)
    return r
  }
  if (side === "start") {
    const next = texts.find(t => whole(t).compareBoundaryPoints(Range.START_TO_START, point) >= 0)
    return next ? next.run.range.start : null
  }
  const before = [...texts].reverse().find(t => whole(t).compareBoundaryPoints(Range.END_TO_END, point) <= 0)
  return before ? before.run.range.end : null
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
