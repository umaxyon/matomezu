// 文字枠の字を置く所と、文字枠を文字に寄せる大きさ: 幅と折り返しは base の文字計算（フォントのデータ。文字の装飾を読み、太字は太字の幅）で出し、ブラウザには測らせない。
// 箱（box）のある文字枠は、字を枠の端から textBoxInset だけ内側に置く

import type { Rect, Size } from "../../../plugin-api"
import { parseRich, type RichLine, richWidth, wrapRich } from "../../base"
import type { TextBox } from "./props"

type VAlign = "top" | "middle" | "bottom"
const drawnVAlignOf = (vAlign: unknown): VAlign => (vAlign === "middle" || vAlign === "bottom" ? vAlign : "top")

// 字を書くアイテム（文字枠・吹き出し）の文字の大きさ（px）の既定
export const DEFAULT_FONT_SIZE = 24
// 文字の大きさ（px）の下限と上限
export const MIN_FONT_SIZE = 1
export const MAX_FONT_SIZE = 1000
// 線・楕円・長方形と箱の枠の太さ（px）の既定
export const DEFAULT_STROKE_WIDTH = 1
// 枠の色が「枠なし」を表す値（未設定は、文字色の枠）
export const NO_OUTLINE = "none"
// 文字枠の行の高さ（文字の大きさに対する倍率）。文字枠の絵と書き換えの入力、置くときの大きさが同じ値を使う
export const TEXT_LINE_HEIGHT = 1.3
// 行の数 lineCount と文字の大きさ fontSize から、字の高さ（余白は含まない）。空でも 1 行分
export const textLinesHeight = (lineCount: number, fontSize: number): number =>
  Math.max(1, lineCount) * fontSize * TEXT_LINE_HEIGHT
// 文字が空の文字枠の幅（px）: 1 文字より狭く、カーソルが 3 つ並ぶくらい。文字を打つと文字の幅に寄る
export const EMPTY_TEXT_WIDTH = 12

// 文字枠の、字の置き方を決める項目
export interface TextLook {
  fontSize?: number
  box?: TextBox
  pad?: number // 箱の余白（px）
}

// 箱の余白と角丸の丸みの、大きさ（pad）が書かれていないときの値（字の大きさに対する倍率）
const BOX_PAD = 0.5
// 書ける余白（px）の上限（いちばん大きい字の、書かれていないときの余白）
export const MAX_BOX_PAD = MAX_FONT_SIZE * BOX_PAD

// 箱の枠の太さ（枠を描かなければ 0）
const boxStrokeWidth = (box: TextBox): number => (box.stroke === NO_OUTLINE ? 0 : (box.width ?? DEFAULT_STROKE_WIDTH))

// 箱の余白（角丸の丸みも同じ）
export const textBoxPad = (look: TextLook): number =>
  look.box ? (look.pad ?? (look.fontSize ?? DEFAULT_FONT_SIZE) * BOX_PAD) : 0

// 字を置く所の、文字枠の端からの空き（箱が無ければ 0。箱は余白と枠の太さ）。描く・書く・寄せる・折り返しを測る所が使う
export const textBoxInset = (look: TextLook): number => (look.box ? textBoxPad(look) + boxStrokeWidth(look.box) : 0)

// 字の置き方が look の文字枠 rect を to に変えても、字が紙の上で動かない枠: 空き（textBoxInset）の差だけ、四方へ同じに広げるか縮める（真ん中が動かないので、回した枠でも同じ）。
// 余白だけで埋まっている枠を縮めれば、幅と高さは 0 以下にもなる
export function insetRect(rect: Rect, look: TextLook, to: TextLook): Rect {
  const by = textBoxInset(to) - textBoxInset(look)
  return { x: rect.x - by, y: rect.y - by, w: rect.w + 2 * by, h: rect.h + 2 * by }
}

// 文字の右にカーソルの分だけ足す幅（px）
const CARET = 2

const fontOf = (size: number) => ({ size, weight: 400 as const })
const fontSizeOf = (look: TextLook) => look.fontSize ?? DEFAULT_FONT_SIZE

// 文字枠の幅 frameWidth のうち、字を置ける幅
const textWidthIn = (look: TextLook, frameWidth: number) => Math.max(frameWidth - 2 * textBoxInset(look), 0)

// 文字枠の幅 frameWidth より長い行があるか（始めから折り返している枠か）
export function wrapsIn(text: string, look: TextLook, frameWidth: number): boolean {
  const font = fontOf(fontSizeOf(look))
  const room = textWidthIn(look, frameWidth)
  return parseRich(text, "rich-heads").some(line => richWidth(line, font) > room + 1)
}

// 幅 width の文字枠に描く行（枠の大きさを決めたのと同じ折り返し。折り返さない枠は、いちばん長い行の幅の枠なので折り返さない）
export const textFrameLines = (text: string, look: TextLook, width: number): RichLine[] =>
  wrapRich(text, textWidthIn(look, width), fontOf(fontSizeOf(look)), "rich-heads")

// 幅 size.w・高さ size.h の文字枠の、字の大きさを look から to に変えたときの幅と高さ: 字が占める分だけ変え、字の右と下の空きは今の大きさのままにする。
// 折り返している枠は、同じ所で折り返すよう、字を置ける幅を字と同じ倍率で変える。字がはみ出している向きは、保つ空きが無いので、字を置ける幅か高さを字と同じ倍率で変える
export function textScaledSize(
  text: string,
  look: TextLook,
  to: TextLook,
  size: { w: number; h: number },
): { w: number; h: number } {
  const ratio = fontSizeOf(to) / fontSizeOf(look)
  // 字を置ける所（余白の内側）を字と同じ倍率で変えた、枠の大きさ whole の新しい値（余白だけで埋まっている枠は、枠ごと変える）
  const scaled = (whole: number) => {
    const room = whole - 2 * textBoxInset(look)
    return room > 0 ? room * ratio + 2 * textBoxInset(to) : whole * ratio
  }
  // now（字が占める大きさ）が next になったときの、枠の大きさ whole の新しい値
  const kept = (whole: number, now: number, next: number) => (whole < now ? scaled(whole) : whole + next - now)
  // 離したときの丸め（小数 2 桁）で折り返しが変わらないよう、切り上げる
  const scaledW = Math.ceil(scaled(size.w) * 100) / 100
  if (!wrapsIn(text, look, size.w)) {
    const now = textFitSize(text, look, null)
    const next = textFitSize(text, to, null)
    return { w: size.w < now.w ? scaledW : kept(size.w, now.w, next.w), h: kept(size.h, now.h, next.h) }
  }
  return { w: scaledW, h: kept(size.h, textFitSize(text, look, size.w).h, textFitSize(text, to, scaledW).h) }
}

// 字が枠に入りきらないときは上寄せで描く（下で切る見え方を保つ）
export function textDrawnVAlign(text: string, look: TextLook, size: Size, vAlign: unknown): VAlign {
  return textFitSize(text, look, size.w).h > size.h + 1 ? "top" : drawnVAlignOf(vAlign)
}

// 枠の高さ frameH の内側に、高さ textH の字を縦の位置 vAlign で置くときの、上からのずらし
export function textVShift(frameH: number, inset: number, textH: number, vAlign: VAlign): number {
  const room = frameH - 2 * inset - textH
  if (room <= 0 || vAlign === "top") return 0
  return vAlign === "middle" ? room / 2 : room
}

// 文字 text を収める文字枠の幅と高さ（箱の余白と枠を含む）。折り返さない枠（wrapWidth が null）は、いちばん長い行の幅に合わせ、
// 折り返す枠は幅 wrapWidth（文字枠の幅）のまま、高さだけを行の数に合わせる。空のときの字の幅は EMPTY_TEXT_WIDTH
export function textFitSize(text: string, look: TextLook, wrapWidth: number | null): { w: number; h: number } {
  const size = fontSizeOf(look)
  const font = fontOf(size)
  const inset = textBoxInset(look)
  const lines =
    wrapWidth === null
      ? parseRich(text, "rich-heads")
      : wrapRich(text, textWidthIn(look, wrapWidth), font, "rich-heads")
  const widest = Math.max(0, ...lines.map(line => richWidth(line, font)))
  return {
    w: wrapWidth ?? Math.max(EMPTY_TEXT_WIDTH, Math.ceil(widest) + CARET) + Math.ceil(2 * inset),
    h: Math.ceil(textLinesHeight(lines.length, size) + 2 * inset),
  }
}
