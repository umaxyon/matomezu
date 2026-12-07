// クエスチョンの質問文: マークダウンで描き、字を選べる（ドラッグで写せる）。文字どおりの \n は、読む前に本当の改行にする（questionMarkdown）。
// ページの上（問いの画面）はページのタイプのテーマキーで描き、ページの外（チケットスクリーンの答えの枠）は onSkin でスキンの値で描く。
// field を渡せば、描いた字をそのページのフィールドの字のアンカーにする（鳥の道具で字を選んで、伝言やマークを付けられる）
import { useMemo } from "react"
import { CompactMarkdown } from "../../../base/ui"
import { questionMarkdown, questionOffsets } from "../question-text"
import styles from "./QuestionText.module.css"

export function QuestionText({
  text,
  of,
  onSkin,
  className,
  field,
}: {
  text: string
  of: string
  onSkin?: boolean
  className?: string
  field?: string
}) {
  const anchor = useMemo(
    () => (field === undefined ? undefined : { field, source: text, ...questionOffsets(text) }),
    [field, text],
  )
  return (
    <CompactMarkdown
      className={className ? `${styles.text} ${className}` : styles.text}
      text={questionMarkdown(text)}
      of={of}
      onSkin={onSkin}
      anchor={anchor}
    />
  )
}
