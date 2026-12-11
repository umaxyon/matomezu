// ピクトと字の配置: ピクトを上に置き、字（文字の装飾を読む）をそのすぐ下に、テキスト最大幅で折り返して置く。寄せ align で、ピクトと字を一緒に寄せる
// （真ん中はピクトと字の真ん中、左はピクトと字の左の端、右は右の端をそろえる）。
// シェイプと、字を外に出した形（形の輪郭をピクトにする）が共に使う。枠（ピクトと字を合わせた四角）の幅は、ピクトと字の広いほうに合わせて狭まる。
// 字は最大の幅を超えるときと、手で改行したときだけ折り返す。高さはピクトと字の行数から決まる
import type { Rect, Size } from "../../../core/geom"
import { type RichLine, richWidth, wrapRich } from "../text/rich"
import { type Align, TEXT_LOOK } from "../text/text-fields"

// 寸法（px）。ArtView.module.css と同じ値にする
export const ART_LOOK = {
  padY: 4, // 上下の余白
  padX: 4, // 字の左右の余白
  gap: 2, // ピクトと字の間
  line: TEXT_LOOK.line, // 字の 1 行の高さ
  font: TEXT_LOOK.caption,
  maxW: 160, // テキスト最大幅の既定（これより長い字は折り返す）
  minW: 64, // 枠の一番狭い幅
  minFigure: 16, // ピクトの一番小さい幅と高さ
} as const

const L = ART_LOOK

// ピクトと字の配置の入力: ピクトの大きさ、テキスト最大幅（枠の左右の余白を含む）、字、ピクトと字の寄せ
export interface FigureInput {
  figure: Size
  wrap: number
  caption: string
  align: Align
}

// 配置: 枠の大きさと、枠の左上からのピクトと字の四角（字が無ければ text はピクトのすぐ下の大きさ 0 の四角）と、字の行
export interface FigureLayout {
  size: Size
  figure: Rect
  text: Rect
  lines: RichLine[]
  align: Align // ピクトと字の寄せ（字の行も、この寄せで並べる）
}

// テキスト最大幅の一番狭い値（ピクトの幅に余白を足した幅か、枠の一番狭い幅の広いほう）
export const minWrap = (figure: Size): number => Math.max(L.minW, figure.w + 2 * L.padX)

// ピクトと字の配置
export function figureLayout({ figure, wrap, caption, align }: FigureInput): FigureLayout {
  const room = Math.max(wrap, minWrap(figure)) - 2 * L.padX
  const lines = caption === "" ? [] : wrapRich(caption, Math.max(room, 1), L.font, "rich")
  const textW = lines.length > 0 ? Math.max(...lines.map(l => richWidth(l, L.font))) : 0
  const w = Math.max(minWrap(figure), Math.ceil(textW) + 2 * L.padX)
  const textY = L.padY + figure.h + L.gap
  const h = L.padY + figure.h + (lines.length > 0 ? L.gap + lines.length * L.line : 0) + L.padY
  // 幅 width の物を、枠の中で寄せた左の端
  const xOf = (width: number) => (align === "left" ? L.padX : align === "right" ? w - L.padX - width : (w - width) / 2)
  return {
    size: { w, h },
    figure: { x: xOf(figure.w), y: L.padY, w: figure.w, h: figure.h },
    text: { x: xOf(textW), y: textY, w: textW, h: lines.length * L.line },
    lines,
    align,
  }
}
