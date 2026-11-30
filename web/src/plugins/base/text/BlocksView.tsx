// ブロックの並びのビュー: blocks.ts の blocksLayout のとおりに、ブロックを上から描き、間に区切り線を引く（区切り線は形の中いっぱい）。
// ブロックは自分の列の中に 1 行ずつ、装飾（太字・文字の色）を付けて、寄せに倣って描く（ブラウザには折り返させない）。区切り線の色は lineColor（CSS の値）。
// どのブロックにも data-block（id）を付ける（押した所からブロックを引く・そばにスタンドを立てるのに使う）
import type { CSSProperties } from "react"
import styles from "./BlocksView.module.css"
import { type BlockLook, blocksLayout } from "./blocks"
import { RichText } from "./RichText"

export function BlocksView({
  blocks,
  inner,
  least,
  maxH,
  lineColor,
}: {
  blocks: readonly BlockLook[]
  inner: number // 形の中の幅（枠と左右の余白の内側）
  least: number // 列の一番狭い幅
  maxH: number // 並びに使える高さ
  lineColor: string
}) {
  const laid = blocksLayout(blocks, inner, least, maxH)
  return (
    <div className={styles.blocks} style={{ "--block-line": lineColor, height: laid.height } as CSSProperties}>
      {laid.rules.map(y => (
        <hr key={y} className={styles.rule} style={{ top: y }} />
      ))}
      {laid.blocks.map(b => (
        <div
          key={b.id}
          className={styles.block}
          data-block={b.id}
          data-align={b.align}
          style={{ top: b.y, left: b.column.x, width: b.column.w }}
        >
          {b.lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 行は折り返した順の並びで、並べ替えない
            <div key={i} className={styles.line}>
              <RichText line={line} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
