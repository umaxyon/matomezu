// ブロックの並びのビュー: blocks.ts の blocksLayout のとおりに、ブロックを上から描き、間に区切り線を引く（区切り線は形の中いっぱい）。
// ブロックは自分の列の中に 1 行ずつ、装飾（太字・文字の色）を付けて、寄せに倣って描く（ブラウザには折り返させない）。区切り線の色は lineColor（CSS の値）。
// どのブロックにも data-block（id）を付ける（押した所からブロックを引く・そばにスタンドを立てるのに使う）。
// 使う形は、ブロックごとの要素に付ける物（ref・押したとき・選んでいるか）を blockAttrs で、並び全体に付ける物（キーの範囲など）を attrs で渡せる。
// grips のブロックには、列の動かせる端（blockSides）につまみを出す。つまみを横にドラッグするとそのブロックの列の幅を描き直し、離したら onWidth に
// ブロックと幅を渡す（中いっぱいになれば FULL_WIDTH。変わっていなければ呼ばない）。
// editor のブロックは、行の代わりに editor の node（その場で書く入力Formなど）をそのブロックの列に描く
import {
  type CSSProperties,
  type HTMLAttributes,
  type PointerEvent,
  type ReactNode,
  type Ref,
  useRef,
  useState,
} from "react"
import { NO_STAGE } from "../../../core/stage"
import { useReadStage } from "../../../ui/view-hooks"
import { toPaperDelta } from "../utils/paper-delta"
import styles from "./BlocksView.module.css"
import { type BlockLook, blockSides, blocksLayout, blockWidthAfter } from "./blocks"
import { FULL_WIDTH } from "./caption-body"
import { RichText } from "./RichText"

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
  onWidth?: (block: string, width: number | typeof FULL_WIDTH) => void
  editor?: { block: string; node: ReactNode } // 行の代わりに node を描くブロック
}) {
  // ステージは、つまみを動かしたときに倍率だけを読む（選んだ物が変わっても、並びを描き直さない）
  const readStage = useReadStage()
  // 列の端をつかんでいるドラッグ（ブロック・つかんだ側・画面の上の始めの x）と、そのブロックの今の幅（動かしていなければ null）
  const grab = useRef<{ pointer: number; block: string; side: "left" | "right"; start: number } | null>(null)
  const [dragged, setDragged] = useState<{ block: string; width: number | typeof FULL_WIDTH } | null>(null)
  const shown = dragged
    ? blocks.map(b =>
        b.id === dragged.block ? { ...b, width: dragged.width === FULL_WIDTH ? undefined : dragged.width } : b,
      )
    : blocks
  const laid = layout(shown, inner, least, maxH)
  const widthAt = (b: BlockLook, side: "left" | "right", clientX: number, start: number) => {
    const at = readStage()
    return at === NO_STAGE
      ? FULL_WIDTH
      : blockWidthAfter(b, inner, least, side, toPaperDelta(at, { x: clientX - start, y: 0 }).x)
  }
  const grip = (b: BlockLook, side: "left" | "right") => ({
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      grab.current = { pointer: e.pointerId, block: b.id, side, start: e.clientX }
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const g = grab.current
      if (g?.pointer === e.pointerId) setDragged({ block: b.id, width: widthAt(b, g.side, e.clientX, g.start) })
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      const g = grab.current
      if (g?.pointer !== e.pointerId) return
      e.stopPropagation()
      grab.current = null
      setDragged(null)
      const next = widthAt(b, g.side, e.clientX, g.start)
      if (next !== (b.width ?? FULL_WIDTH)) onWidth?.(b.id, next)
    },
    onPointerCancel: () => {
      grab.current = null
      setDragged(null)
    },
    onDoubleClick: (e: { stopPropagation(): void }) => e.stopPropagation(),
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
              return <div key={side} className={styles.grip} data-block-grip={side} {...grip(look, side)} />
            })}
        </div>
      ))}
    </div>
  )
}
