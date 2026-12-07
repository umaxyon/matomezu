// 用語の意味の文を描く: バッククォートで囲んだ所は、記号を除いて等幅で見せる（ほかの書式は文字のまま）
import { EmojiText } from "../../../base/ui"
import styles from "./MeaningText.module.css"

export function MeaningText({ text }: { text: string }) {
  // 囲みで割ると、奇数番目が囲みの中
  return text.split(/`([^`\n]+)`/).map((part, i) =>
    i % 2 === 1 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: 区切りは文字の順の並びで、並べ替えない
      <code key={i} className={styles.code}>
        <EmojiText text={part} />
      </code>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: 区切りは文字の順の並びで、並べ替えない
      <EmojiText key={i} text={part} />
    ),
  )
}
