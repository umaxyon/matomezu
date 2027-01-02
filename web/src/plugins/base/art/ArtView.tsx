// シェイプのアイテムのビュー: 作ったプラグインが渡した絵（Picture。picture.ts）を上の真ん中にピクトの大きさ（縦と横を別に伸ばす）で描き、
// すぐ下にキャプションを、テキスト最大幅で折り返した行（size.ts の figureLayout）で真ん中に置く。
// ピクトは部品の役割で塗り分ける（ArtView.module.css）。色（color）があれば、絵の色のテーマキーをその色で上書きする（色の無いスティックマンは文字の色）
import type { CSSProperties, ReactNode } from "react"
import type { Size } from "../../../core/geom"
import type { ItemViewProps } from "../../../ui/plugin"
import { useSkinScheme } from "../../../ui/skins/scheme"
import { usePageDark } from "../book-look/use-dark-scheme"
import { RichText } from "../text/RichText"
import styles from "./ArtView.module.css"
import { type ArtProps, artLayout } from "./art"
import { paintVars } from "./paint"
import type { Picture } from "./picture"
import type { FigureLayout } from "./size"

// 絵の SVG（ビューとアイコンが共に使う）
// size は描く大きさ（無ければピクトの決まった大きさ。縦横の比を保たずに伸ばす）
// flipped なら左右を返す（左向き）
// dark（暗い所に描く）なら、線の色を自分で決める絵は、線が地に沈まないように、同じ部品を明るく太く描いた縁を下に敷く
function PictureSvg({
  picture,
  className,
  size,
  flipped,
  dark,
}: {
  picture: Picture
  className?: string | undefined
  size?: Size
  flipped?: boolean
  dark?: boolean
}) {
  const { w, h } = picture.size
  const parts = picture.parts.map(([part, tag, attrs], i) => {
    const Tag = tag
    // biome-ignore lint/suspicious/noArrayIndexKey: 部品は絵の描く順の並びで、並べ替えない
    return <Tag key={i} data-part={part} {...attrs} />
  })
  return (
    <svg
      className={className}
      viewBox={`0 0 ${w} ${h}`}
      width={size?.w ?? w}
      height={size?.h ?? h}
      preserveAspectRatio="none"
      aria-hidden="true"
      style={picture.lineWidth === undefined ? undefined : ({ "--art-line-width": picture.lineWidth } as CSSProperties)}
    >
      <g transform={flipped ? `translate(${w} 0) scale(-1 1)` : undefined}>
        {dark && picture.colors && <g className={styles.rim}>{parts}</g>}
        {parts}
      </g>
    </svg>
  )
}

// シェイプの枠: 絵 children を上の真ん中に、キャプションをすぐ下に描く（vars は枠に当てる CSS 変数、color は形の色）。絵を自分で描くプラグインの形も使う
export function CaptionedFigure({
  lines,
  align,
  vars,
  color,
  children,
}: Pick<FigureLayout, "lines" | "align"> & {
  vars?: Readonly<Record<string, string>> | undefined
  color?: string | undefined
  children: ReactNode
}) {
  return (
    <div className={styles.art} style={vars as CSSProperties} data-color={color}>
      {children}
      <FigureCaption lines={lines} align={align} />
    </div>
  )
}

export function artView(picture: Picture) {
  // 描く大きさ size は枠（字に合わせて狭めた幅）で、その幅で折り返してもテキスト最大幅で折り返した行と同じになる
  return function ArtView({ props, size }: ItemViewProps<ArtProps>) {
    const dark = usePageDark()
    const { figure, lines, align } = artLayout(picture.size, props, size.w)
    return (
      <CaptionedFigure lines={lines} align={align} vars={paintVars(picture, props.color)} color={props.color}>
        <PictureSvg
          picture={picture}
          className={styles.picture}
          size={figure}
          flipped={props.facing === "left"}
          dark={dark}
        />
      </CaptionedFigure>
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

// 向きを選ぶ並びに見せる、形の色 color を塗った絵（高さ height。ダイアログの明暗で描く）
export function FacingPicture({
  picture,
  color,
  height,
  flipped,
}: {
  picture: Picture
  color: string | undefined
  height: number
  flipped: boolean
}) {
  const { w, h } = picture.size
  const dark = useSkinScheme() === "dark"
  return (
    <span style={paintVars(picture, color) as CSSProperties}>
      <PictureSvg
        picture={picture}
        className={styles.picture}
        size={{ w: (height * w) / h, h: height }}
        flipped={flipped}
        dark={dark}
      />
    </span>
  )
}

// ツールボックスのアイコン: 絵を 24×24 の中に縮めて描く
export function artIcon(picture: Picture) {
  return <PictureSvg picture={picture} className={styles.icon} />
}
