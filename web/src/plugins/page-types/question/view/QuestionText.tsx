// クエスチョンの質問文: マークダウンで描き、字を選べる（ドラッグで写せる）。AI が改行を文字どおりの \n（バックスラッシュと n）で書くことがあるので、読む前に本当の改行にする。
// ページの上（問いの画面）はページのタイプのテーマキーで描き、ページの外（チケットスクリーンの答えの枠）は onSkin でスキンの値で描く
import { CompactMarkdown } from "../../../base/ui"
import styles from "./QuestionText.module.css"

// 文 text の、文字どおりの \n を本当の改行にした物
export const questionMarkdown = (text: string): string => text.replace(/\\n/g, "\n")

export function QuestionText({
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
  return (
    <CompactMarkdown
      className={className ? `${styles.text} ${className}` : styles.text}
      text={questionMarkdown(text)}
      of={of}
      onSkin={onSkin}
    />
  )
}
