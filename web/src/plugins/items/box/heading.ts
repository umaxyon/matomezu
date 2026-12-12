// 見出し: 枠も塗りも無い、太字の字だけの形。幅と高さは字から決まり（改行で行を分け、幅では折り返さない）、
// 角のつまみで字ごと大きさを変える（縦横の比を保ち、求めた幅を字の大きさ fontSize に写す）。線はつなげる。子は持てない。
// 字の幅は base の文字計算（フォントのデータ）で出すので、画面でも常駐でも同じ大きさになる。画面（HeadingView）はこの値のとおりに描く
import { z } from "zod"
import type { Size } from "../../../plugin-api"
import { type Font, parseRich, type RichLine, richText, richWidth } from "../../base"
import { kit } from "./kit"

// 字の大きさ（px）の範囲と、置いたときの大きさ
export const HEADING_FONT = { min: 8, max: 200, start: 28 } as const
// 行の高さ（字の大きさに対する倍率）。ビューと入力Formも同じ値を使う
export const HEADING_LINE_HEIGHT = 1.3
// 字が空の見出しの幅（字の大きさに対する倍率。字の大きさと一緒に伸び縮みする）
const EMPTY_WIDTH = 0.5

const HeadingPropsSchema = z
  .strictObject({
    text: richText(
      "The heading's text, drawn in bold. A line break starts a new line; it does not wrap.",
      "rich",
    ).default(""),
    fontSize: z
      .number()
      .min(HEADING_FONT.min)
      .max(HEADING_FONT.max)
      .default(HEADING_FONT.start)
      .describe(`Text size in pixels (${HEADING_FONT.min} to ${HEADING_FONT.max})`),
  })
  .describe(
    "A heading: bold text with no border and no fill, such as the title of a page. Its width and height come from its text and fontSize (w and h are not kept). Resizing it by w scales the text: fontSize follows, and the height follows the width",
  )
export type HeadingProps = z.output<typeof HeadingPropsSchema>

const fontOf = (size: number): Font => ({ size, weight: 700 })

// 描く行（改行で分けた行。折り返さない）
export const headingLines = (props: Pick<HeadingProps, "text">): RichLine[] => parseRich(props.text, "rich")

// 字を収める大きさ: いちばん長い行の幅と、行の数の高さ（字が空なら、字の大きさに比べた幅の 1 行）
export function headingSize(props: HeadingProps): Size {
  const font = fontOf(props.fontSize)
  const lines = headingLines(props)
  const widest = Math.max(...lines.map(line => richWidth(line, font)))
  const w = widest > 0 ? widest : props.fontSize * EMPTY_WIDTH
  return { w: Math.ceil(w), h: Math.ceil(lines.length * props.fontSize * HEADING_LINE_HEIGHT) }
}

// 幅 w にする字の大きさ（字の幅は字の大きさに比例する。取れる範囲に収め、0.01 px 刻み）
function fontSizeForWidth(props: HeadingProps, w: number): number {
  const now = headingSize(props).w
  const wanted = now > 0 ? (props.fontSize * w) / now : props.fontSize
  const fitted = Math.min(HEADING_FONT.max, Math.max(HEADING_FONT.min, wanted))
  return Math.round(fitted * 100) / 100
}

// 字を書いている間の、その場の編集の名前（heading-write.ts）
export const HEADING_WRITE = kit.name("heading-write")
// 置いた見出しに続けて字を書いている間の、その場の編集の名前
export const HEADING_PLACED_WRITE = kit.name("heading-placed-write")

// 名前は最初の空白だけでない行
const labelOf = (props: Pick<HeadingProps, "text">): string =>
  props.text.split("\n").find(line => line.trim() !== "") ?? ""

const START = headingSize({ text: "", fontSize: HEADING_FONT.start })

export const HEADING = kit.defineShape({
  id: "shape-heading",
  kind: "shape",
  version: 1,
  title: "Heading",
  capabilities: ["connectable", "resizable"],
  toolbox: true,
  props: HeadingPropsSchema,
  // 置いたら、字を書き始める
  "@matomezu/paper:in-place": { added: HEADING_PLACED_WRITE },
  size: START,
  min: headingSize({ text: "", fontSize: HEADING_FONT.min }),
  sizeOf: s => headingSize(s.props),
  resizedTo: (s, size) => ({ ...s, props: { ...s.props, fontSize: fontSizeForWidth(s.props, size.w) } }),
  stretch: "ratio",
  labelOf: s => labelOf(s.props),
  search: {
    piecesOf: s => [{ piece: "text", text: s.props.text, marks: "rich" as const }],
    props: ["text"],
  },
  // AI に見せる描いた色は字だけ（枠も塗りも無い）
  aiPaint: { roles: { text: "var(--heading-text)" } },
  tokens: [{ id: kit.name("heading-text"), fallback: "text" }],
})
