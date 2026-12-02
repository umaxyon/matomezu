// クエスチョンの質問文を描く: AI が改行を文字どおりの \n（バックスラッシュと n）で書くことがあるので、本当の改行と同じに <br/> で改行して見せる
import { Fragment } from "react"
import { EmojiText } from "../../../base/ui"

// 文 text を行に分ける（本当の改行と、文字どおりの \n で）
export const questionLines = (text: string): string[] => text.split(/\r?\n|\\n/)

export function QuestionText({ text, className }: { text: string; className?: string }) {
  const lines = questionLines(text)
  return (
    <p className={className}>
      {lines.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 行は文から作り直すだけで、並べ替えない
        <Fragment key={i}>
          {i > 0 && <br />}
          <EmojiText text={line} />
        </Fragment>
      ))}
    </p>
  )
}
