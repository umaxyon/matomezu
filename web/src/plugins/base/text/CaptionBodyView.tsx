// キャプションと本文のビュー: キャプション（1 行で、収まらなければ … で切る。キャプションも本文も無ければ描かない）、本文が出るなら区切り線と本文を、caption-body.ts の captionBodyLayout のとおりに描く。
// 寄せはそれぞれの項目（captionAlign・bodyAlign）。本文は本文の列の中に 1 行ずつ、装飾（太字・文字の色）を付けて描く（ブラウザには折り返させない）。
// grips なら、本文の列の動かせる端（bodySides）につまみを出す。つまみを横にドラッグすると本文の列の幅を描き直し、離したら onBodyWidth に本文の幅を渡す
// （中いっぱいになれば FULL_WIDTH。変わっていなければ呼ばない）。区切り線の色は lineColor（CSS の値）
import type { CSSProperties } from "react"
import styles from "./CaptionBodyView.module.css"
import { bodySides, bodyWidthAfter, type CaptionBodyProps, captionBodyLayout } from "./caption-body"
import { type ColumnSide, FULL_WIDTH } from "./column"
import { OneLineText } from "./OneLineText"
import { RichText } from "./RichText"
import { type ColumnWidth, useColumnDrag } from "./useColumnDrag"

// 本文の列は 1 つだけ
const BODY = "body"

export function CaptionBodyView({
  props,
  inner,
  least,
  maxH,
  grips,
  lineColor,
  onBodyWidth,
}: {
  props: CaptionBodyProps
  inner: number // 形の中の幅（枠と左右の余白の内側）
  least: number // 本文の列の一番狭い幅
  maxH: number // 塊に使える高さ
  grips: boolean
  lineColor: string
  onBodyWidth: (width: ColumnWidth) => void
}) {
  const { dragged, grip } = useColumnDrag((_id, width) => onBodyWidth(width))
  const shown: CaptionBodyProps =
    dragged === null ? props : { ...props, bodyWidth: dragged.width === FULL_WIDTH ? undefined : dragged.width }
  const { body, rule, column } = captionBodyLayout(shown, inner, least, maxH)
  const hasBody = body.length > 0
  const dragColumn = {
    id: BODY,
    width: props.bodyWidth,
    widthAfter: (side: ColumnSide, dx: number) => bodyWidthAfter(props, inner, least, side, dx),
  }
  return (
    <div className={styles.block} style={{ "--block-line": lineColor } as CSSProperties} data-text-block>
      {(props.caption !== "" || hasBody) && (
        <OneLineText
          as="div"
          className={styles.caption}
          data-align={props.captionAlign}
          marks="rich"
          text={props.caption}
        />
      )}
      {rule && <hr className={styles.rule} style={{ marginLeft: column.x, width: column.w }} />}
      {hasBody && (
        <div className={styles.body} data-align={props.bodyAlign} style={{ marginLeft: column.x, width: column.w }}>
          {body.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 行は折り返した順の並びで、並べ替えない
            <div key={i} className={styles.line} data-line>
              <RichText line={line} />
            </div>
          ))}
          {grips &&
            bodySides(props).map(side => (
              <div key={side} className={styles.bodyGrip} data-body-grip={side} {...grip(dragColumn, side)} />
            ))}
        </div>
      )}
    </div>
  )
}
