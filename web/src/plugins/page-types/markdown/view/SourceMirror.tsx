// ソースのペインの写し: テキストFormの下に同じ字の並びで重ね、高さを決め、行番号・カーソルのある行の下線・空白の印を描く（字は見せない）。
// 続く行のまとまり（source-chunks.ts）ごとに描き、変わったまとまりだけを描き直す。
// 原文の中の位置は要素に持たず、並び（SourceLines）で行を引いて、その行の要素の中を数える
import { Fragment, memo } from "react"
import type { PaneMarks } from "../scroll-sync"
import type { LineSpot, SourceChunk, SourceLines } from "../source-chunks"
import { blankRuns } from "../source-look"
import styles from "./MarkdownView.module.css"

interface Props {
  chunks: readonly SourceChunk[]
  current: LineSpot | "none" // 下線を引く行
  blanks: boolean // 空白を印で見せるか
  mirrorRef: (el: HTMLPreElement | null) => void
}

export function SourceMirror({ chunks, current, blanks, mirrorRef }: Props) {
  return (
    <pre ref={mirrorRef} className={`${styles.source} ${styles.sourceCopy}`} aria-hidden>
      {chunks.map((chunk, i) => (
        <MirrorChunk
          key={chunk.id}
          lines={chunk.lines}
          current={current !== "none" && current.chunk === i ? current.line : "none"}
          blanks={blanks}
        />
      ))}
    </pre>
  )
}

const MirrorChunk = memo(function MirrorChunk({
  lines,
  current,
  blanks,
}: {
  lines: readonly string[]
  current: number | "none"
  blanks: boolean
}) {
  return (
    <div>
      {lines.map((line, i) => (
        <MirrorLine
          // biome-ignore lint/suspicious/noArrayIndexKey: まとまりの中の何番目の行かで区別する（同じ字の行がいくつも在る）
          key={i}
          line={line}
          current={i === current}
          blanks={blanks}
        />
      ))}
    </div>
  )
})

// 1 行（折り返せば何段にもなる）
const MirrorLine = memo(function MirrorLine({
  line,
  current,
  blanks,
}: {
  line: string
  current: boolean
  blanks: boolean
}) {
  return (
    <div className={styles.line} data-line="" data-current={current ? true : undefined}>
      {blanks
        ? blankRuns(line).map((r, i) =>
            r.blank ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: 字の並びの中の位置で区別する
              <span key={i} className={styles.blank} data-blank={r.blank}>
                {r.text}
              </span>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: 字の並びの中の位置で区別する
              <Fragment key={i}>{r.text}</Fragment>
            ),
          )
        : line}
      {/* 空の行も、テキストFormと同じ高さにする（幅の無い字） */}
      {line === "" && "\u200b"}
    </div>
  )
})

const lineElement = (mirror: HTMLElement, spot: LineSpot): Element | undefined =>
  mirror.children[spot.chunk]?.children[spot.line]

// 写しの中の、原文の位置 at の所
function mirrorSpot(mirror: HTMLElement, lines: SourceLines, at: number): { node: Node; offset: number } | null {
  const spot = lines.at(at)
  const line = lineElement(mirror, spot)
  if (!line) return null
  let left = spot.offset
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
  let last: Text | null = null
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.data === "\u200b") continue
    if (left <= n.data.length) return { node: n, offset: left }
    left -= n.data.length
    last = n
  }
  return last ? { node: last, offset: last.data.length } : { node: line, offset: 0 }
}

// 写し mirror（描いてある行は lines）の上の、当たり hits（原文の [start, end)）の Range
export function mirrorRanges(
  mirror: HTMLElement | null,
  lines: SourceLines,
  hits: readonly { start: number; end: number }[],
): Range[] {
  if (!mirror) return []
  return hits.flatMap(hit => {
    const [from, to] = [mirrorSpot(mirror, lines, hit.start), mirrorSpot(mirror, lines, hit.end)]
    if (!from || !to) return []
    const range = document.createRange()
    range.setStart(from.node, from.offset)
    range.setEnd(to.node, to.offset)
    return [range]
  })
}

// スクロールするペイン pane の中の写しの、ブロック（原文の中の始まりの位置 starts）ごとの上端（ブロックは行の頭から始まるので、その行の上端）と、いちばん下
export function mirrorMarks(
  pane: HTMLElement,
  mirror: HTMLElement,
  lines: SourceLines,
  starts: readonly number[],
): PaneMarks {
  const top = pane.getBoundingClientRect().top - pane.scrollTop
  const blocks = new Map<number, number>()
  for (const start of starts) {
    const line = lineElement(mirror, lines.at(start))
    if (line) blocks.set(start, line.getBoundingClientRect().top - top)
  }
  return { blocks, end: pane.scrollHeight - pane.clientHeight }
}
