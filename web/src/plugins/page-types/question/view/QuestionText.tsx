// クエスチョンの質問文: マークダウンで描き、字を選べる（ドラッグで写せる）。文字どおりの \n は、読む前に本当の改行にする（questionMarkdown）。
// 問いの画面では色だけスキンに合わせる。ページの外は onSkin で字体や余白にも既定値を使う。
// field を渡せば、描いた字をそのページのフィールドの字のアンカーにする（鳥ツールで字を選んで、伝言やマークを付けられる）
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
      onSkin={onSkin || "colors"}
      anchor={anchor}
    />
  )
}
