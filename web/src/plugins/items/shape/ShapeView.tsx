// 形のアイテムのビュー: 形の輪郭（outline.ts）を SVG で描き、キャプションを 1 行（収まらなければ … で切る）で真ん中に置く。
// 輪郭とキャプションの空きは size.ts の shapeLayout が決め、ビューはそのとおりに描く。寄せは captionAlign。
// 回せる形は、向き（turned）が横向きなら、輪郭を反時計回りに 90 度回し、キャプションも回して縦に置く。
// 形はページのテーマの形のテーマキーで描く。色（color）があれば、塗りと文字のテーマキーをその色で上書きする（paint.ts）
import type { CSSProperties } from "react"
import type { ItemProps } from "../../../plugin-api"
import type { ItemViewProps } from "../../../plugin-api/ui"
import { OneLineText } from "../../base/ui"
import type { Outline, ShapeKind } from "./outline"
import { paintVars } from "./paint"
import styles from "./ShapeView.module.css"
import type { ROUNDED } from "./shapes"
import { shapeLayout } from "./size"

type ShapeProps = ItemProps<typeof ROUNDED.item.id>

// 輪郭の図形（線の太さの半分だけ内側に描き、四角からはみ出さない）
export function OutlineShape({ outline: o }: { outline: Outline }) {
  return (
    <g transform="translate(1 1)">
      {o.kind === "polygon" ? (
        <polygon points={o.points} />
      ) : o.kind === "rect" ? (
        <rect width={o.w} height={o.h} rx={o.rx} />
      ) : (
        <ellipse cx={o.w / 2} cy={o.h / 2} rx={o.w / 2} ry={o.h / 2} />
      )}
    </g>
  )
}

export function shapeView(kind: ShapeKind) {
  return function ShapeView({ props, size }: ItemViewProps<ShapeProps>) {
    const turned = "turned" in props && props.turned === true
    const { outline, inset } = shapeLayout(kind, size, turned)
    return (
      <div className={styles.frame} data-shape-kind={kind} data-turned={turned || undefined}>
        <div className={styles.shape} style={paintVars(props.color) as CSSProperties} data-color={props.color}>
          <svg className={styles.outline} width={size.w} height={size.h} aria-hidden="true">
            <OutlineShape outline={outline} />
          </svg>
          {props.caption !== "" && (
            <OneLineText
              as="div"
              className={styles.caption}
              data-align={props.captionAlign}
              data-turned={turned || undefined}
              style={turned ? { width: size.h - 2 * inset } : { left: inset, right: inset }}
              marks="rich"
              text={props.caption}
            />
          )}
        </div>
      </div>
    )
  }
}
