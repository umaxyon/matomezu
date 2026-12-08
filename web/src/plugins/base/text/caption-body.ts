// キャプションと本文: キャプション 1 行・区切り線・本文を上から並べたもの（データのアイテムやリストの行など、キャプションと本文を持つ形が共に使う）。
// 本文は本文の列の幅で折り返し、高さに収まらない分は最後に出す行の終わりに … を付けて切る。区切り線は本文が無くても引く（収まる高さなら）。本文が 1 行も出ない高さなら、区切り線だけ。
// 本文の列は、本文の幅（bodyWidth）を書いていればその幅（キャプションの幅と、一番狭い列の幅より狭くはしない。中の幅より広ければ中いっぱい）で、
// 置き場所はキャプションの寄せに倣う。寸法は形の中の幅（枠と左右の余白の内側）で受け取る。画面（CaptionBodyView）はこの値のとおりに描く

import { clampRich, plainText, type RichLine, wrapRich } from "./rich"
import { type Align, captionTextWidth, captionTruncated, TEXT_LOOK } from "./text-fields"

const L = TEXT_LOOK
// キャプション 1 行の高さと、区切り線とその上下の間の高さ
const BLOCK_CAPTION = L.line
const BLOCK_RULE = 2 * L.ruleGap + 1

// キャプションの下の、区切り線（rule なら）と本文 lines 行の高さ（本文が 0 行なら区切り線も出さないので 0）。
// キャプションと本文を持つ形が、本文の行数から高さを決めるときに使う
export const bodyHeight = (lines: number, rule: boolean): number =>
  lines > 0 ? (rule ? BLOCK_RULE : 0) + lines * L.line : 0

// キャプションの下の高さ height に一番近い本文の行数（0 から。bodyHeight の逆。区切り線の半分より低ければ 0）
export function bodyLines(height: number, rule: boolean): number {
  const line = rule ? BLOCK_RULE : 0
  if (height < line / 2) return 0
  return Math.max(0, Math.round((height - line) / L.line))
}

// キャプションと本文の項目
export interface CaptionBodyProps {
  caption: string
  rule: boolean
  body: string
  captionAlign: Align
  bodyAlign: Align
  bodyWidth?: number | undefined
}

// キャプションと本文の名前（物の名前を出す所が使う。base の labelOf）: キャプション、空白だけなら本文の最初の空でない行（どちらも無ければ空）
export const captionBodyLabel = (props: Pick<CaptionBodyProps, "caption" | "body">): string =>
  props.caption.trim() !== "" ? props.caption : (props.body.split("\n").find(l => l.trim() !== "") ?? "")

// キャプションと本文の文字（形の文字。base の textOf）: 装飾を外したキャプションと本文を、改行でつなぐ（空の物は飛ばす）
export const captionBodyText = (props: Pick<CaptionBodyProps, "caption" | "body">): string =>
  [plainText(props.caption, "rich"), plainText(props.body, "rich-heads")].filter(t => t !== "").join("\n")

// キャプションと本文が空か（キャプションも本文も無い。空白だけの文字は空とは見ない。描く側もそう見る）
export const captionBodyEmpty = (props: Pick<CaptionBodyProps, "caption" | "body">): boolean =>
  props.caption === "" && props.body === ""

// 本文の列: 中の左からの位置と幅
export interface BodyColumn {
  x: number
  w: number
}

export interface CaptionBodyLayout {
  body: RichLine[] // 描く本文の行（本文が無いか、1 行も出ない高さなら空）
  rule: boolean // 区切り線を引くか
  column: BodyColumn
  height: number // 塊の高さ（キャプション・区切り線・出す本文の行）
}

// 本文の幅を縮められる一番狭い幅: キャプションの幅（20 字まで）と least（形の一番狭い中の幅）の広いほう
export const bodyMinWidth = (props: CaptionBodyProps, least: number): number =>
  Math.max(captionTextWidth(props.caption), least)

// 中の幅 inner の本文の列（本文の幅が無いか、中より広ければ中いっぱい）
export function bodyColumn(props: CaptionBodyProps, inner: number, least: number): BodyColumn {
  const cw = Math.min(inner, Math.max(props.bodyWidth ?? inner, bodyMinWidth(props, least)))
  const x = props.captionAlign === "left" ? 0 : props.captionAlign === "right" ? inner - cw : (inner - cw) / 2
  return { x, w: cw }
}

// 本文の列が中いっぱい（本文の幅を持たない）
export const FULL_WIDTH = "full"

// 本文の列の端（side）をつかんで、紙の上で dx だけ横に動かしたときの本文の幅（中いっぱいになれば FULL_WIDTH。本文の幅を消す）。
// キャプションが中央寄せなら両側が同じだけ縮み、左寄せなら右の端、右寄せなら左の端だけが動く
export function bodyWidthAfter(
  props: CaptionBodyProps,
  inner: number,
  least: number,
  side: "left" | "right",
  dx: number,
): number | typeof FULL_WIDTH {
  const now = bodyColumn(props, inner, least).w
  const grow = side === "right" ? dx : -dx
  const next = Math.round(now + (props.captionAlign === "center" ? 2 * grow : grow))
  if (next >= inner) return FULL_WIDTH
  return Math.max(next, bodyMinWidth(props, least))
}

// 本文の列の端のうち、つかんで動かせる側（キャプションの寄せの側の端は動かさない）
export const bodySides = (props: Pick<CaptionBodyProps, "captionAlign">): readonly ("left" | "right")[] =>
  props.captionAlign === "left" ? ["right"] : props.captionAlign === "right" ? ["left"] : ["left", "right"]

// 中の幅 inner・高さ maxH に収めたキャプションと本文（本文は収まる行まで）
export function captionBodyLayout(
  props: CaptionBodyProps,
  inner: number,
  least: number,
  maxH: number,
): CaptionBodyLayout {
  const column = bodyColumn(props, inner, least)
  const rule = props.rule && maxH >= BLOCK_CAPTION + BLOCK_RULE
  const head = BLOCK_CAPTION + (rule ? BLOCK_RULE : 0)
  if (props.body === "") return { body: [], rule, column, height: head }
  const fits = Math.floor((maxH - head) / L.line)
  if (fits <= 0) return { body: [], rule, column, height: head }
  const body = clampRich(wrapRich(props.body, column.w, L.body, "rich-heads"), fits, column.w, L.body)
  return { body, rule: props.rule, column, height: BLOCK_CAPTION + bodyHeight(body.length, props.rule) }
}

// 本文を全部出したとき（maxLines があれば、本文をその行数までにしたとき）のキャプションと本文の高さ（中の幅 inner で折り返す。区切り線は本文が無くても数える）
export function captionBodyHeight(props: CaptionBodyProps, inner: number, least: number, maxLines = Infinity): number {
  if (props.body === "") return BLOCK_CAPTION + (props.rule ? BLOCK_RULE : 0)
  const lines = wrapRich(props.body, bodyColumn(props, inner, least).w, L.body, "rich-heads").length
  return BLOCK_CAPTION + bodyHeight(Math.min(lines, maxLines), props.rule)
}

// 中の幅 inner・高さ maxH に収めたキャプションと本文のうち、全部は出ない物（キャプションは … で切れた、本文は行が切れたか出ない）
export function captionBodyTruncated(
  props: CaptionBodyProps,
  inner: number,
  least: number,
  maxH: number,
): { caption: boolean; body: boolean } {
  const laid = captionBodyLayout(props, inner, least, maxH)
  const all = props.body === "" ? 0 : wrapRich(props.body, laid.column.w, L.body, "rich-heads").length
  return { caption: props.caption !== "" && captionTruncated(props.caption, inner), body: all > laid.body.length }
}
