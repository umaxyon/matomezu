// 短い文のマークダウン（郵便の本文・クエスチョンの問いの文など）: 見出しを、まわりの題より小さく抑えて描く。段落の中の改行 1 つは利用者の設定（SOFT_BREAK）で描く。
// ページの上で描く所は、そのページのタイプが MARKDOWN_DOCUMENT_TOKENS を tokens に並べ、テーマの値で描く。ページの外で描く所は onSkin で、スキンの値の CSS 変数を当てる（on-skin.tsx）
import type { CSSProperties } from "react"
import { useUserSetting } from "../../../ui/view-hooks"
import { MarkdownDocumentView } from "./MarkdownDocumentView"
import { markdownDocumentOnSkin } from "./on-skin"
import { SOFT_BREAK, softBreakOf } from "./soft-break"
import { useMarkdownDocument } from "./use-markdown-document"

const SMALL_HEADINGS = {
  "--markdown-h1-size": "1.15em",
  "--markdown-h2-size": "1.1em",
  "--markdown-h3-size": "1.05em",
} as CSSProperties

// text: 原文。of: 読む物（郵便・ページなど）の id（替わったらその場で読み直す）
export function CompactMarkdown({
  text,
  of,
  onSkin,
  className,
}: {
  text: string
  of: string
  onSkin?: boolean
  className?: string
}) {
  const document = useMarkdownDocument(text, of)
  const softBreak = softBreakOf(useUserSetting(SOFT_BREAK.id))
  return (
    <div className={className} style={onSkin ? { ...markdownDocumentOnSkin(), ...SMALL_HEADINGS } : SMALL_HEADINGS}>
      <MarkdownDocumentView document={document} softBreak={softBreak} />
    </div>
  )
}
