// 文字枠の字を置く所と、文字枠を文字に寄せる大きさ: 幅と折り返しは base の文字計算（フォントのデータ。文字の装飾を読み、太字は太字の幅）で出し、ブラウザには測らせない。
// 箱（box）のある文字枠は、字を枠の端から textBoxInset（slide.ts）だけ内側に置く

import { parseRich, type RichLine, richWidth, wrapRich } from "../../base"
import { DEFAULT_FONT_SIZE, EMPTY_TEXT_WIDTH, TEXT_LINE_HEIGHT, type TextLook, textBoxInset } from "./slide"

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
    h: Math.ceil(Math.max(1, lines.length) * size * TEXT_LINE_HEIGHT + 2 * inset),
  }
}
