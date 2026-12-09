// 形のアイテムのビュー: 形の輪郭（outline.ts）を SVG で描き、キャプションを 1 行（収まらなければ … で切る）で真ん中に置く。
// 輪郭とキャプションの空きは size.ts の shapeLayout が決め、ビューはそのとおりに描く。寄せは captionAlign。
// 回せる形は、向き（turned）が横向きなら、輪郭を反時計回りに 90 度回し、キャプションも回して縦に置く。
// 形はページのテーマの形のテーマキーで描く（番号の丸は自分の組で置き換える。paint.ts の shapeVars）。色（color）があれば、塗りと文字のテーマキーをその色で上書きする（paint.ts）。
// 星形はキャプションを切らずに、形の外へはみ出して描く（outline.ts の overflows）
import type { CSSProperties } from "react"
import type { ItemProps } from "../../../plugin-api"
import type { ItemViewProps } from "../../../plugin-api/ui"
import { OUTLINE_RULES, type Outline, TEXT_LOOK } from "../../base"
import { OneLineText, OutlineShape, RichString } from "../../base/ui"
import { SHAPE_RULES, type ShapeKind } from "./outline"
import { shapeVars } from "./paint"
import styles from "./ShapeView.module.css"
import type { ROUNDED } from "./shapes"
import { shapeLayout } from "./size"

// 形の項目（星形は寄せを持たない）
type ShapeProps = Omit<ItemProps<typeof ROUNDED.item.id>, "captionAlign"> &
  Partial<Pick<ItemProps<typeof ROUNDED.item.id>, "captionAlign">>

// 輪郭の図形（線の太さの半分だけ内側に描き、四角からはみ出さない）
export function InsetOutline({ outline }: { outline: Outline }) {
  return (
    <g transform="translate(1 1)">
      <OutlineShape outline={outline} />
    </g>
  )
}

export function shapeView(kind: ShapeKind) {
  const rule = SHAPE_RULES[kind]
  return function ShapeView({ props, size }: ItemViewProps<ShapeProps>) {
    const turned = "turned" in props && props.turned === true
    const { outline, inset } = shapeLayout(kind, size, turned)
    const paint = shapeVars(kind, props.color)
    return (
      <div className={styles.frame} data-shape-kind={kind} data-turned={turned || undefined}>
        <div className={styles.shape} style={paint as CSSProperties} data-color={props.color}>
          <svg className={styles.outline} width={size.w} height={size.h} aria-hidden="true">
            <InsetOutline outline={outline} />
          </svg>
          {props.caption !== "" &&
            (rule.overflows ? (
              <OverflowCaption
                text={props.caption}
                middle={OUTLINE_RULES[rule.form].textMiddle}
                size={"captionSize" in props && typeof props.captionSize === "number" ? props.captionSize : undefined}
              />
            ) : (
              <OneLineText
                as="div"
                className={styles.caption}
                data-align={props.captionAlign}
                data-turned={turned || undefined}
                style={turned ? { width: size.h - 2 * inset } : { left: inset, right: inset }}
                marks="rich"
                text={props.caption}
              />
            ))}
        </div>
      </div>
    )
  }
}

// 切らないキャプション（星形）: 1 行のまま、形の真ん中（外形の textMiddle の高さ）に置き、形より長ければ左右へはみ出す。
// 字の大きさ size（無ければ形の字の大きさ）に合わせて、行の高さも同じ割合で変える
function OverflowCaption({ text, middle, size }: { text: string; middle: number; size: number | undefined }) {
  const font = size ?? TEXT_LOOK.caption.size
  const line = (font * TEXT_LOOK.line) / TEXT_LOOK.caption.size
  return (
    <div
      className={styles.overflowCaption}
      style={{ top: `${middle * 100}%`, fontSize: font, lineHeight: `${line}px` }}
    >
      <RichString text={text} />
    </div>
  )
}
