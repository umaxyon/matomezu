// シェイプのアイテムのビュー: 作ったプラグインが渡した絵（Picture。picture.ts）を上の真ん中にピクトの大きさ（縦と横を別に伸ばす）で描き、
// すぐ下にキャプションを、テキスト最大幅で折り返した行（size.ts の figureLayout）で真ん中に置く。
// ピクトは部品の役割で塗り分ける（ArtView.module.css）。色（color）があれば、絵の色のテーマキーをその色で上書きする（色の無いスティックマンは文字の色）
import type { CSSProperties } from "react"
import type { Size } from "../../../core/geom"
import type { ItemViewProps } from "../../../ui/plugin"
import { RichText } from "../text/RichText"
import styles from "./ArtView.module.css"
import { type ArtProps, artLayout } from "./art"
import { paintVars } from "./paint"
import type { Picture } from "./picture"
import type { FigureLayout } from "./size"

// 絵の SVG（ビューとアイコンが共に使う）
// size は描く大きさ（無ければピクトの決まった大きさ。縦横の比を保たずに伸ばす）
function PictureSvg({ picture, className, size }: { picture: Picture; className?: string; size?: Size }) {
  const { w, h } = picture.size
  return (
    <svg
      className={className}
      viewBox={`0 0 ${w} ${h}`}
      width={size?.w ?? w}
      height={size?.h ?? h}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {picture.parts.map(([part, tag, attrs], i) => {
        const Tag = tag
        // biome-ignore lint/suspicious/noArrayIndexKey: 部品は絵の描く順の並びで、並べ替えない
        return <Tag key={i} data-part={part} {...attrs} />
      })}
    </svg>
  )
}

export function artView(picture: Picture) {
  // 描く大きさ size は枠（字に合わせて狭めた幅）で、その幅で折り返してもテキスト最大幅で折り返した行と同じになる
  return function ArtView({ props, size }: ItemViewProps<ArtProps>) {
    const { figure, lines, align } = artLayout(picture, props, size.w)
    return (
      <div className={styles.art} style={paintVars(props.color) as CSSProperties} data-color={props.color}>
        <PictureSvg picture={picture} className={styles.picture} size={figure} />
        <FigureCaption lines={lines} align={align} />
      </div>
    )
  }
}

// ピクトのすぐ下のキャプション: figureLayout の折り返した行を、寄せ align で並べる（行が無ければ描かない）。ほかのプラグインの、字を外に出す形も使う
export function FigureCaption({ lines, align }: Pick<FigureLayout, "lines" | "align">) {
  if (lines.length === 0) return null
  return (
    <div className={styles.caption} style={{ textAlign: align }}>
      {lines.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 行はキャプションの順の並びで、並べ替えない
        <div key={i}>
          <RichText line={line} />
        </div>
      ))}
    </div>
  )
}

// ツールボックスのアイコン: 絵を 24×24 の中に縮めて描く
export function artIcon(picture: Picture) {
  return <PictureSvg picture={picture} className={styles.icon} />
}
