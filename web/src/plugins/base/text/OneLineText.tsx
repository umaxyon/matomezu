// データから来る文字（ブックから来る名前・題名など）を 1 行で描く要素: 収まらなければ … で切り、絵で描く字は EmojiText で描く。marks が rich なら文字の装飾を読む（検索の marks と同じ値）。
// 並べ方・色・太さは className（呼ぶ側の物）で決め、この要素は 1 行で切る事だけを受け持つ（… で切る CSS を呼ぶ側で書かない）。
// highlight の範囲（text の中の [始め, 終わり)、UTF-16 の位置）は、その className の mark で包む（どこを包むかは呼ぶ側が決める）
import type { HTMLAttributes } from "react"
import { EmojiText } from "./EmojiText"
import styles from "./OneLineText.module.css"
import { RichString } from "./RichText"

interface OneLineHighlight {
  ranges: readonly (readonly [number, number])[]
  className?: string
}

type Marks = { marks?: "none"; highlight?: OneLineHighlight } | { marks: "rich"; highlight?: never }

export function OneLineText({
  text,
  as: Tag = "span",
  marks = "none",
  highlight,
  className,
  ...rest
}: { text: string; as?: "span" | "div" | "p" } & Marks & Omit<HTMLAttributes<HTMLElement>, "children">) {
  return (
    <Tag className={className === undefined ? styles.line : `${styles.line} ${className}`} {...rest}>
      {marks === "rich" ? (
        <RichString text={text} />
      ) : highlight === undefined ? (
        <EmojiText text={text} />
      ) : (
        <Highlighted text={text} highlight={highlight} />
      )}
    </Tag>
  )
}

// text を highlight の範囲で切り、範囲は mark で包む。範囲は前から順で重ならない物として読み、外に出た所は text の端までにする
function Highlighted({ text, highlight }: { text: string; highlight: OneLineHighlight }) {
  const pieces: { text: string; marked: boolean }[] = []
  let at = 0
  for (const [from, to] of highlight.ranges) {
    const start = Math.max(at, Math.min(from, text.length))
    const end = Math.min(to, text.length)
    if (end <= start) continue
    if (start > at) pieces.push({ text: text.slice(at, start), marked: false })
    pieces.push({ text: text.slice(start, end), marked: true })
    at = end
  }
  if (at < text.length) pieces.push({ text: text.slice(at), marked: false })
  return pieces.map((p, i) =>
    p.marked ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: 同じ文字の並びの中の位置で見分ける
      <mark key={i} className={highlight.className}>
        <EmojiText text={p.text} />
      </mark>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: 同じ文字の並びの中の位置で見分ける
      <EmojiText key={i} text={p.text} />
    ),
  )
}
