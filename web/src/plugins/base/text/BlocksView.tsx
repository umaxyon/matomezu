// ブロックの並びのビュー: blocks.ts の blocksLayout のとおりに、ブロックを上から描き、間に区切り線を引く（区切り線は形の中いっぱい）。
// ブロックは自分の列の中に 1 行ずつ、装飾（太字・文字の色）を付けて、寄せに倣って描く（ブラウザには折り返させない）。区切り線の色は lineColor（CSS の値）。
// どのブロックにも data-block（id）を付ける（押した所からブロックを引く・そばにスタンドを立てるのに使う）。
// 使う形は、ブロックごとの要素に付ける物（ref・押したとき・選んでいるか）を blockAttrs で、並び全体に付ける物（キーの範囲など）を attrs で渡せる。
// grips のブロックには、列の動かせる端（blockSides）につまみを出す。つまみを横にドラッグするとそのブロックの列の幅を描き直し、離したら onWidth に
// ブロックと幅を渡す（中いっぱいになれば FULL_WIDTH。変わっていなければ呼ばない）。
// editor のブロックは、行の代わりに editor の node（その場で書く入力Formなど）をそのブロックの列に描く
import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from "react"
import styles from "./BlocksView.module.css"
import { type BlockLook, blockSides, blocksLayout, blockWidthAfter } from "./blocks"
import { type ColumnSide, FULL_WIDTH } from "./column"
import { RichText } from "./RichText"
import { type ColumnWidth, useColumnDrag } from "./useColumnDrag"

// ブロックの要素に付ける物（data-selected で選んでいる見た目にする）
export type BlockAttrs = HTMLAttributes<HTMLDivElement> & {
  ref?: Ref<HTMLDivElement> | ((el: Element | null) => void)
  "data-selected"?: boolean
}

export function BlocksView({
  blocks,
  layout = blocksLayout,
  inner,
  least,
  maxH,
  lineColor,
  blockAttrs,
  attrs,
  grips,
  onWidth,
  editor,
}: {
  blocks: readonly BlockLook[]
  layout?: (blocks: readonly BlockLook[], inner: number, least: number, maxH: number) => ReturnType<typeof blocksLayout>
  inner: number // 形の中の幅（枠と左右の余白の内側）
  least: number // 列の一番狭い幅
  maxH: number // 並びに使える高さ
  lineColor: string
  blockAttrs?: (id: string) => BlockAttrs
  attrs?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, unknown> & { ref?: Ref<HTMLDivElement> }
  grips?: string // つまみを出すブロックの id
  onWidth?: (block: string, width: ColumnWidth) => void
  editor?: { block: string; node: ReactNode } // 行の代わりに node を描くブロック
}) {
  const { dragged, grip } = useColumnDrag((block, width) => onWidth?.(block, width))
  const shown = dragged
    ? blocks.map(b =>
        b.id === dragged.id ? { ...b, width: dragged.width === FULL_WIDTH ? undefined : dragged.width } : b,
      )
    : blocks
  const laid = layout(shown, inner, least, maxH)
  const columnOfBlock = (b: BlockLook) => ({
    id: b.id,
    width: b.width,
    widthAfter: (side: ColumnSide, dx: number) => blockWidthAfter(b, inner, least, side, dx),
  })
  return (
    <div
      {...attrs}
      className={styles.blocks}
      style={{ "--block-line": lineColor, height: laid.height } as CSSProperties}
    >
      {laid.rules.map(y => (
        <hr key={y} className={styles.rule} style={{ top: y }} />
      ))}
      {laid.blocks.map(b => (
        <div
          key={b.id}
          {...blockAttrs?.(b.id)}
          className={styles.block}
          data-block={b.id}
          data-align={b.align}
          style={{ top: b.y, left: b.column.x, width: b.column.w }}
        >
          {editor?.block === b.id
            ? editor.node
            : b.lines.map((line, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 行は折り返した順の並びで、並べ替えない
                <div key={i} className={styles.line} data-line>
                  <RichText line={line} />
                </div>
              ))}
          {grips === b.id &&
            blockSides(b.align).map(side => {
              const look = blocks.find(x => x.id === b.id) as BlockLook
              return (
                <div key={side} className={styles.grip} data-block-grip={side} {...grip(columnOfBlock(look), side)} />
              )
            })}
        </div>
      ))}
    </div>
  )
}
