// 用語の意味の文を描く: バッククォートで囲んだ所は、記号を除いて等幅で見せる（ほかの書式は文字のまま）。changed は濃くする所（diff.ts）
import { EmojiText } from "../../../base/ui"
import type { Span } from "./diff"
import styles from "./MeaningText.module.css"

const UNCHANGED: readonly Span[] = []

export function MeaningText({ text, changed = UNCHANGED }: { text: string; changed?: readonly Span[] }) {
  let at = 0
  // 囲みで割ると、奇数番目が囲みの中
  return text.split(/`([^`\n]+)`/).map((part, i) => {
    const code = i % 2 === 1
    const start = at + (code ? 1 : 0)
    at = start + part.length + (code ? 1 : 0)
    const Tag = code ? "code" : "span"
    return (
      <Tag key={start} className={code ? styles.code : undefined}>
        <ChangedText text={part} start={start} changed={changed} />
      </Tag>
    )
  })
}

// 文の start から始まる一部 text を、変わった所で割って描く
export function ChangedText({ text, start = 0, changed }: { text: string; start?: number; changed: readonly Span[] }) {
  const inside = changed
    .map(([from, to]) => [Math.max(from - start, 0), Math.min(to - start, text.length)] as const)
    .filter(([from, to]) => from < to)
  return (
    <>
      {inside.map(([from, to], i) => (
        <span key={from}>
          <EmojiText text={text.slice(inside[i - 1]?.[1] ?? 0, from)} />
          <mark className={styles.changed}>
            <EmojiText text={text.slice(from, to)} />
          </mark>
        </span>
      ))}
      <EmojiText text={text.slice(inside.at(-1)?.[1] ?? 0)} />
    </>
  )
}
