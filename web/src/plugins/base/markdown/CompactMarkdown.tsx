// 短い文のマークダウン（郵便の本文・クエスチョンの問いの文など）: 見出しを、まわりの題より小さく抑えて描く。段落の中の改行 1 つは利用者の設定（SOFT_BREAK）で描く。
// ページの上で描く所は、base が持つ MARKDOWN_DOCUMENT_TOKENS をそのページのタイプが名指し（borrowedTokens）、テーマの値で描く。ページの外で描く所は onSkin で、スキンの値の CSS 変数を当てる（on-skin.tsx）
import { type CSSProperties, useCallback, useMemo, useRef } from "react"
import { useUserSetting } from "../../../ui/view-hooks"
import { useAnchorTextRef } from "../stand/anchor-context"
import { NO_SPAN } from "../stand/anchor-text"
import { MarkdownDocumentView } from "./MarkdownDocumentView"
import { markdownDocumentOnSkin } from "./on-skin"
import type { MarkdownDocument } from "./parse"
import { renderedRanges, renderedSpan } from "./rendered-ranges"
import { SOFT_BREAK, softBreakOf } from "./soft-break"
import { useMarkdownDocument } from "./use-markdown-document"

const SMALL_HEADINGS = {
  "--markdown-h1-size": "1.15em",
  "--markdown-h2-size": "1.1em",
  "--markdown-h3-size": "1.05em",
} as CSSProperties

const INHERITED_SIZE = { "--markdown-font-size": "1em" } as CSSProperties

// 描いた字を、開いているページのフィールド field の字のアンカーにする（鳥ツールで字を選び、スタンドはその字のそばに立つ）。
// source はフィールドの字で、描く原文 text は source を直した物。toSource は text の位置 → source の位置、toText はその逆
export interface CompactAnchor {
  field: string
  source: string
  toSource(at: number): number
  toText(at: number): number
}

// text: 原文。of: 読む物（郵便・ページなど）の id（替わったらその場で読み直す）。anchor を渡せば字のアンカーにする。
// inheritSize なら、本文の字の大きさを決めず、まわりの字の大きさで描く
export function CompactMarkdown({
  text,
  of,
  onSkin,
  className,
  anchor,
  inheritSize,
}: {
  text: string
  of: string
  onSkin?: boolean | "colors"
  className?: string
  anchor?: CompactAnchor
  inheritSize?: boolean
}) {
  const document = useMarkdownDocument(text, of)
  const softBreak = softBreakOf(useUserSetting(SOFT_BREAK.id))
  const headings = inheritSize ? { ...SMALL_HEADINGS, ...INHERITED_SIZE } : SMALL_HEADINGS
  const style = onSkin ? { ...markdownDocumentOnSkin(onSkin === "colors"), ...headings } : headings
  if (anchor) return <Anchored className={className} style={style} document={document} anchor={anchor} />
  return (
    <div className={className} style={style}>
      <MarkdownDocumentView document={document} softBreak={softBreak} />
    </div>
  )
}

// 字のアンカーにした、描いた文書
function Anchored({
  className,
  style,
  document,
  anchor,
}: {
  className: string | undefined
  style: CSSProperties
  document: MarkdownDocument
  anchor: CompactAnchor
}) {
  const softBreak = softBreakOf(useUserSetting(SOFT_BREAK.id))
  const ref = useRef<HTMLDivElement | null>(null)
  const { field, source, toSource, toText } = anchor
  const drawn = useMemo(
    () => ({
      text: source,
      stands: "always" as const,
      rangesOf: (span: { start: number; end: number }) =>
        ref.current
          ? renderedRanges(ref.current, document.blocks, [{ start: toText(span.start), end: toText(span.end) }])
          : [],
      spanOf: (range: Range) => {
        const at = ref.current ? renderedSpan(ref.current, document.blocks, range) : "none"
        return at === "none" ? NO_SPAN : { field, start: toSource(at.start), end: toSource(at.end) }
      },
    }),
    [document, field, source, toSource, toText],
  )
  const anchorRef = useAnchorTextRef(field, drawn)
  const both = useCallback(
    (el: HTMLDivElement | null) => {
      ref.current = el
      anchorRef(el)
    },
    [anchorRef],
  )
  return (
    <div className={className} style={style} ref={both}>
      <MarkdownDocumentView document={document} softBreak={softBreak} />
    </div>
  )
}
