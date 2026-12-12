// 注意書きの大きさと並び: 左に色の帯、その内側の余白の中に、題（1 行。太字）と本文（文字の装飾を読み、幅で折り返す）を上から並べる。
// 文字の色を持つ注意書きは、文字の色の絵を、題の頭（題が無ければ本文の頭。本文はその右の列で折り返す）に置く。
// 幅は利用者が決め、高さは中身から決まる（本文は切らない。題は 1 行に収まらなければ … で切る）。
// 文字の幅と折り返しは base の text で計算するので、画面でも常駐でも同じ行になる。画面（NoticeView）はこの値のとおりに描く
import type { Size } from "../../../plugin-api"
import {
  captionFullWidth,
  captionTextWidth,
  captionTruncated,
  NOT_TRUNCATED,
  type PartRect,
  type RichLine,
  type ShownLines,
  TEXT_LOOK,
  type Truncated,
  wrapRich,
} from "../../base"

// 寸法（px）。NoticeView.module.css と同じ値にする
export const NOTICE_LOOK = {
  band: 4, // 左の色の帯の幅
  padX: 10, // 帯の右と、右の余白
  padY: 8, // 上下の余白
  mark: 16, // 文字の色のピクトの大きさ（丸の直径）
  markGap: 6, // ピクトと字の間
  gap: 2, // 題と本文の間
  line: TEXT_LOOK.line,
  caption: TEXT_LOOK.caption,
  body: TEXT_LOOK.body,
} as const
const L = NOTICE_LOOK

// 置いたときの幅と、縮められる一番狭い幅
export const NOTICE_W = 280
export const NOTICE_MIN_W = 120

// 並べる中身: 題・本文と、文字の色の絵を置くか
export interface NoticeContent {
  caption: string
  body: string
  marked: boolean
}

// 帯と左右の余白の内側の幅
const innerOf = (w: number): number => Math.max(w - L.band - 2 * L.padX, 1)
// 絵とその右の間の幅（ピクトが無ければ 0）
const markSpace = (c: NoticeContent): number => (c.marked ? L.mark + L.markGap : 0)

export interface NoticeLayout {
  captionX: number // 題の字の左（中の左から）
  captionW: number // 題の字の幅（1 行。超えれば … で切れる）
  body: RichLine[] // 本文の行
  bodyX: number // 本文の列の左（中の左から）
  bodyY: number // 本文の上（中の上から）
}

// 幅 w の並び: 題があればピクトは題の頭、本文は題の下に中いっぱい。題が無ければピクトは本文の頭で、本文はピクトの右の列
export function noticeLayout(c: NoticeContent, w: number): NoticeLayout {
  const inner = innerOf(w)
  const mark = markSpace(c)
  const titled = c.caption !== ""
  const bodyX = titled ? 0 : mark
  const body = c.body === "" ? [] : wrapRich(c.body, Math.max(inner - bodyX, 1), L.body, "rich-heads")
  return {
    captionX: mark,
    captionW: Math.max(inner - mark, 1),
    body,
    bodyX,
    bodyY: titled ? L.line + (body.length > 0 ? L.gap : 0) : 0,
  }
}

// 幅 w の高さ（題も本文も無ければ 1 行ぶん）
function noticeHeight(c: NoticeContent, w: number): number {
  const laid = noticeLayout(c, w)
  const lines = Math.max(laid.bodyY + laid.body.length * L.line, L.line)
  return 2 * L.padY + lines
}

// 置いた注意書きの大きさ（w が無ければ置いたときの幅。高さはいつも中身から決める）
export function noticeSize(c: NoticeContent, w: number | undefined): Size {
  const width = Math.max(w ?? NOTICE_W, NOTICE_MIN_W)
  return { w: width, h: noticeHeight(c, width) }
}

// 題が切れずに見える幅（20 字まで。帯・余白・絵を含む）。題が無ければ一番狭い幅
export const noticeCaptionWidth = (c: NoticeContent): number =>
  c.caption === "" ? NOTICE_MIN_W : L.band + 2 * L.padX + markSpace(c) + captionTextWidth(c.caption)

// 大きさ size で、全部は出ない文字（題が … で切れる。本文は高さが中身から決まるので切れない）
export function noticeTruncated(c: NoticeContent, size: Size): Truncated {
  const laid = noticeLayout(c, size.w)
  if (c.caption === "" || !captionTruncated(c.caption, laid.captionW)) return NOT_TRUNCATED
  return { parts: ["caption"], w: L.band + 2 * L.padX + markSpace(c) + captionFullWidth(c.caption) }
}

// 大きさ size で描いた本文の行（題は 1 行で折り返さない）
export function noticeShownLines(c: NoticeContent, size: Size): ShownLines[] {
  const { body } = noticeLayout(c, size.w)
  return body.length === 0 ? [] : [{ part: "body", lines: body }]
}

// 大きさ size で描いた字の在る所（形の左上から。AI に見せる重なりが見る）
export function noticeTextRects(c: NoticeContent, size: Size): PartRect[] {
  const laid = noticeLayout(c, size.w)
  const left = L.band + L.padX
  return [
    ...(c.caption === ""
      ? []
      : [{ part: "caption", rect: { x: left + laid.captionX, y: L.padY, w: laid.captionW, h: L.line } }]),
    ...(laid.body.length === 0
      ? []
      : [
          {
            part: "body",
            rect: {
              x: left + laid.bodyX,
              y: L.padY + laid.bodyY,
              w: innerOf(size.w) - laid.bodyX,
              h: laid.body.length * L.line,
            },
          },
        ]),
  ]
}
