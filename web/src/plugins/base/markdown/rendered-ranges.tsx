// 描いた Markdown の文書（MarkdownDocumentView）の上で、原文の [start, end) と描いた要素の Range を行き来する（検索の当たりを光らせる・鳥ツールで選んだ字をスパンにする）。
// 描いた文書は、字を見える字と原文の対応ごとに割った要素（data-markdown-at に原文の頭、置き換えなら data-markdown-end に終わり）を引く。置き換え（エスケープ・文字参照など）は少しでもかかればまるごと当て、
// どの字にも当たらない当たり（記号だけ・画像など）はいちばん外のブロックごと当てる
import type { MarkdownBlock, MarkdownRun } from "./parse"
import { NO_PART, sourceOffsetOf, visiblePartOf } from "./source-runs"

type Spot = { node: Node; offset: number }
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

// 描いた文書 root の上の、当たり hits の Range（blocks は描いた文書のいちばん外のブロック。並びの順に data-markdown-block の要素に当たる）
export function renderedRanges(
  root: HTMLElement,
  blocks: readonly MarkdownBlock[],
  hits: readonly { start: number; end: number }[],
): Range[] {
  if (hits.length === 0) return []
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
  const shifts = new Map<Element, number>(
    tops.map((top, i) => [top, (blocks[i]?.range.start ?? 0) - Number(top.dataset.markdownBlock)]),
  )
  const shiftOf = (el: HTMLElement) => {
    const top = el.closest("[data-markdown-block]")
    return (top && shifts.get(top)) ?? 0
  }
  return [...root.querySelectorAll<HTMLElement>("[data-markdown-at]")].map(el => {
    const [start, length, shift] = [Number(el.dataset.markdownAt), el.textContent?.length ?? 0, shiftOf(el)]
    const end = el.dataset.markdownEnd === undefined ? start + length : Number(el.dataset.markdownEnd)
    return { el, run: { at: 0, length, range: { start: start + shift, end: end + shift } } }
  })
}

// 描いた文書 root の上の Range range の字の、原文の [start, end)（字に当たらなければ none）。
// 端が字の外（記号・画像など）にあれば、頭はその後ろの最初の字の頭へ、終わりはその前の最後の字の終わりへ寄せる。置き換え（エスケープ・文字参照など）の中の端は、頭は頭へ、終わりは終わりへ寄せる
export function renderedSpan(
  root: HTMLElement,
  blocks: readonly MarkdownBlock[],
  range: Range,
): { start: number; end: number } | "none" {
  const tops = [...root.querySelectorAll<HTMLElement>("[data-markdown-block]")]
  const texts = renderedTexts(root, blocks, tops)
  const start = sourceAt(texts, range.startContainer, range.startOffset, "start")
  const end = sourceAt(texts, range.endContainer, range.endOffset, "end")
  return start !== null && end !== null && start < end ? { start, end } : "none"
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
      const at = head.toString().length
      // 境目を選択の外側の文字列の端で返すブラウザもある。そこからは字を取らないので、内側の字へ寄せる
      if (at === (side === "start" ? t.run.length : 0)) break
      return sourceOffsetOf(t.run, at, side)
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
