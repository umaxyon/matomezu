// データから来る文字（ブックから来る名前・題名など）を 1 行で描く要素: 収まらなければ … で切り、絵で描く字は EmojiText で描く。marks が rich なら文字の装飾を読む（検索の marks と同じ値）。
// 並べ方・色・太さは className（呼ぶ側の物）で決め、この要素は 1 行で切る事だけを受け持つ（… で切る CSS を呼ぶ側で書かない）
import type { HTMLAttributes } from "react"
import { EmojiText } from "./EmojiText"
import styles from "./OneLineText.module.css"
import { RichString } from "./RichText"

export function OneLineText({
  text,
  as: Tag = "span",
  marks = "none",
  className,
  ...rest
}: { text: string; as?: "span" | "div" | "p"; marks?: "none" | "rich" } & Omit<
  HTMLAttributes<HTMLElement>,
  "children"
>) {
  return (
    <Tag className={className === undefined ? styles.line : `${styles.line} ${className}`} {...rest}>
      {marks === "rich" ? <RichString text={text} /> : <EmojiText text={text} />}
    </Tag>
  )
}
