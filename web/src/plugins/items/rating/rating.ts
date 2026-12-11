// 星の段階評価: 星を横に並べ（星の数 max は 1〜10）、値 value の所まで塗る形。刻み step は 1 か 0.5（0.5 なら星の半分まで塗る）。
// 星の列（と、出すなら値の数）をピクトにし、そのすぐ下に字（キャプション）をテキスト最大幅で折り返して置く（base の figureLayout。シェイプと同じ置き方）。
// 置いた w はテキスト最大幅で、描く大きさは星と字から決まる。ピクトの四隅のつまみで星の大きさ starSize を変え（星の数はそのまま）、星の数はビューのつまみで変える。
// 値・星の数・刻み・色などは紙の item-update で変える（画面も AI も）。値は星の数を超えず、刻みの倍数でなければ断る。
// 置くときはダイアログを開かない。編集のダイアログも持たない（選んでいる間のバーと、その場の編集で変える）
import { z } from "zod"
import type { Size } from "../../../plugin-api"
import { ART_LOOK, ColorSchema, colorPaint, figureLayout, minWrap, richText, textWidth } from "../../base"
import { kit } from "./kit"

// 星の数の範囲と既定
const STARS = { min: 1, max: 10, default: 5 } as const
// 星の大きさ（px）の範囲と既定
const STAR_SIZE = { min: 12, max: 120, default: 20 } as const
// 刻み: 1（whole）か 0.5（half）
export const STEPS = ["whole", "half"] as const
export type Step = (typeof STEPS)[number]
// 値の数を星の右に出すか
export const VALUE_SHOWNS = ["hidden", "shown"] as const

const RatingPropsObject = z.strictObject({
  caption: richText("Caption under the stars, drawn in bold and wrapped to the width.", "rich").default(""),
  value: z
    .number()
    .min(0)
    .default(0)
    .describe("How many stars are filled: 0 up to max, a multiple of 1 (step whole) or of 0.5 (step half)"),
  max: z
    .number()
    .int()
    .min(STARS.min)
    .max(STARS.max)
    .default(STARS.default)
    .describe(`How many stars are drawn (${STARS.min} to ${STARS.max})`),
  step: z.enum(STEPS).default("whole").describe("The step of value: whole stars (whole) or half stars (half)"),
  valueShown: z
    .enum(VALUE_SHOWNS)
    .default("hidden")
    .describe("Whether value is also written as a number right of the stars (shown) or not (hidden)"),
  starSize: z
    .number()
    .min(STAR_SIZE.min)
    .max(STAR_SIZE.max)
    .default(STAR_SIZE.default)
    .describe("The size of each star in pixels. item-resize's figureH changes it; the number of stars stays"),
  color: ColorSchema.optional().describe(
    "The color of the filled stars (a theme color name or #rrggbb). Without it, the theme's star color",
  ),
})
export type RatingProps = z.output<typeof RatingPropsObject>

// 値が星の数の中で、刻みの倍数か
const unitsOf = (step: Step) => (step === "half" ? 2 : 1)
export const valueFits = (p: Pick<RatingProps, "value" | "max" | "step">): boolean =>
  p.value <= p.max && Number.isInteger(p.value * unitsOf(p.step))
const VALUE_NOT_FIT = "value must be 0 up to max and a multiple of the step (1 for whole, 0.5 for half)"

// 星どうしの間（星の大きさに対する割合）と、星と値の数の間
const GAP_RATE = 0.2
// 値の数の字の大きさ（星の大きさに対する割合）
const NUMBER_RATE = 0.7

// 星の間（px）
export const starGap = (starSize: number): number => Math.round(starSize * GAP_RATE)
// 値の数の字
export const numberFont = (starSize: number) => ({ size: Math.round(starSize * NUMBER_RATE), weight: 700 as const })
// 値の数の文字（0.5 刻みなら小数 1 桁）
export const valueText = (p: Pick<RatingProps, "value" | "step">): string =>
  p.step === "half" ? p.value.toFixed(1) : String(p.value)
// 値の数の幅（値で幅が変わらないよう、その刻みの一番広い数で測る）
function numberWidth(p: Pick<RatingProps, "max" | "step" | "starSize">): number {
  const widest = valueText({ value: p.max, step: p.step })
  return Math.ceil(textWidth(widest, numberFont(p.starSize)))
}

// 星の列の幅（値の数を除く）
export const starsWidth = (p: Pick<RatingProps, "max" | "starSize">): number =>
  p.max * p.starSize + (p.max - 1) * starGap(p.starSize)

// ピクト（星の列と、出すなら値の数）の大きさ
export function pictSize(p: Pick<RatingProps, "max" | "starSize" | "step" | "valueShown">): Size {
  const number = p.valueShown === "shown" ? starGap(p.starSize) + numberWidth(p) : 0
  return { w: starsWidth(p) + number, h: p.starSize }
}

// 置いた形のピクトと字の配置（wrap は置いた w。無ければ既定の幅）
export const ratingLayout = (
  p: Pick<RatingProps, "max" | "starSize" | "step" | "valueShown" | "caption">,
  wrap?: number,
) => figureLayout({ figure: pictSize(p), wrap: wrap ?? ART_LOOK.maxW, caption: p.caption, align: "center" })

// ピクトの左の端から x の所を押したときの値（星の外の間は右の星に入れる。0.5 刻みなら星の左半分は半分）。今の値と同じなら 0
export function pressedValue(p: Pick<RatingProps, "value" | "max" | "step" | "starSize">, x: number): number {
  const pitch = p.starSize + starGap(p.starSize)
  const i = Math.min(p.max - 1, Math.max(0, Math.floor(x / pitch)))
  const within = x - i * pitch
  const v = p.step === "half" && within < p.starSize / 2 ? i + 0.5 : i + 1
  return v === p.value ? 0 : v
}

// ピクトの右の辺を、星の列の左の端から x の所まで引いたときの星の数（一番近い数。1〜10）
export function draggedMax(p: Pick<RatingProps, "starSize">, x: number): number {
  const pitch = p.starSize + starGap(p.starSize)
  const n = Math.round((x + starGap(p.starSize)) / pitch)
  return Math.min(STARS.max, Math.max(STARS.min, n))
}

// 星の数を max にした項目（値が超えれば max に丸める）
export const withMax = (p: Pick<RatingProps, "value">, max: number) => ({ max, value: Math.min(p.value, max) })

// 刻みを step にした項目（0.5 刻みから 1 に変えるときは、値を切り上げる）
export const withStep = (p: Pick<RatingProps, "value">, step: Step) => ({
  step,
  value: step === "whole" ? Math.ceil(p.value) : p.value,
})

// 塗った星の色のテーマキーと、空の星の線のテーマキー
export const RATING_FILL = { id: kit.name("rating-fill"), value: "#f5b301" } as const
const RATING_TOKENS = [
  RATING_FILL,
  { id: kit.name("rating-empty"), value: "#b9b9c4" }, // 空の星の線
  { id: kit.name("rating-text"), fallback: "text" }, // 字と値の数
] as const

// 色 color で塗る CSS 変数（無ければテーマの色のまま）
export function ratingVars(color: string | undefined): Record<string, string> | undefined {
  if (color === undefined) return undefined
  return { "--rating-fill": colorPaint(color).fill }
}

// 一番小さいピクト（星 1 つを一番小さく）
const MIN_PICT = { w: STAR_SIZE.min, h: STAR_SIZE.min }

export const RATING = kit.defineShape({
  id: "shape-rating",
  kind: "shape",
  version: 1,
  title: "Star rating",
  capabilities: ["connectable", "resizable"],
  captionProp: "caption",
  toolbox: "panel",
  props: RatingPropsObject.refine(valueFits, VALUE_NOT_FIT).describe(
    "Stars in a row (max of them), filled up to value, with a caption under them. The stars are the picture (figure): lines can join the stars or the whole. w is the widest the caption may be",
  ),
  size: ratingLayout(RatingPropsObject.parse({})).size,
  min: { w: ART_LOOK.minW, h: 2 * ART_LOOK.padY + MIN_PICT.h },
  sizeOf: s => ratingLayout(s.props, s.w).size,
  // キャプションで幅は広げず（折り返す）、行が増えたら縦に広げる
  captionWidth: s => minWrap(pictSize(s.props)),
  captionHeight: s => ratingLayout(s.props, s.w).size.h,
  stretch: "width",
  figureOf: s => ({ rect: ratingLayout(s.props, s.w).figure, align: "center" }),
  // ピクトの四隅のつまみ: 高さを星の大きさにする（星の数はそのまま。幅は星の数と大きさから決まる）
  resizedFigure: (s, size) => ({
    ...s,
    props: { ...s.props, starSize: Math.min(STAR_SIZE.max, Math.max(STAR_SIZE.min, Math.round(size.h))) },
  }),
  // AI に見せる重なりが見る、キャプションの字の在る所
  partRectsOf: s => {
    const { text, lines } = ratingLayout(s.props, s.w)
    return lines.length > 0 ? [{ part: "caption", rect: text }] : []
  },
  // AI に見せる描いた色（ビューの CSS と同じ変数）
  aiPaint: {
    roles: { fill: "var(--rating-fill)", line: "var(--rating-empty)", text: "var(--rating-text)" },
    vars: s => ratingVars(s.props.color),
  },
  tokens: RATING_TOKENS,
})
