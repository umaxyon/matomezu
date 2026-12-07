// クエスチョンの質問文: マークダウンで描き、字を選べる（ドラッグで写せる）。AI が改行を文字どおりの \n（バックスラッシュと n）で書くことがあるので、読む前に本当の改行にする。
// ページの上（問いの画面）はページのタイプのテーマキーで描き、ページの外（チケットスクリーンの答えの枠）は onSkin でスキンの値で描く。
// field を渡せば、描いた字をそのページのフィールドの字のアンカーにする（鳥の道具で字を選んで、伝言やマークを付けられる）
import { useMemo } from "react"
import { type CompactAnchor, CompactMarkdown } from "../../../base/ui"
import styles from "./QuestionText.module.css"

// 文 text の、文字どおりの \n を本当の改行にした物
export const questionMarkdown = (text: string): string => text.replace(/\\n/g, "\n")

// 文 source を questionMarkdown で直した字と、source の字の位置を写し合う関数
export function questionOffsets(source: string): Pick<CompactAnchor, "toSource" | "toText"> {
  const toSource: number[] = [] // 直した字の位置 → source の位置
  const toText: number[] = [] // source の位置 → 直した字の位置（\n の 2 字の間は、その改行の後ろ）
  for (let at = 0; at < source.length; ) {
    toSource.push(at)
    toText[at] = toSource.length - 1
    const pair = source.startsWith("\\n", at)
    if (pair) toText[at + 1] = toSource.length
    at += pair ? 2 : 1
  }
  toSource.push(source.length)
  toText[source.length] = toSource.length - 1
  const clamp = (list: number[], at: number) => list[Math.max(0, Math.min(at, list.length - 1))] ?? 0
  return { toSource: at => clamp(toSource, at), toText: at => clamp(toText, at) }
}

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
