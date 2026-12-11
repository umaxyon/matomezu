// 絵と字の配置: 絵を上の真ん中に置き、字（文字の装飾を読む）をそのすぐ下に、字の入る最大の幅で折り返して真ん中に置く。
// シェイプと、字を外に出した形（形の輪郭を絵にする）が共に使う。枠（絵と字を合わせた四角）の幅は、絵と字の広いほうに合わせて狭まる。
// 字は最大の幅を超えるときと、手で改行したときだけ折り返す。高さは絵と字の行数から決まる
import type { Rect, Size } from "../../../core/geom"
import { type RichLine, richWidth, wrapRich } from "../text/rich"
import { TEXT_LOOK } from "../text/text-fields"

// 寸法（px）。ArtView.module.css と同じ値にする
export const ART_LOOK = {
  padY: 4, // 上下の余白
  padX: 4, // 字の左右の余白
  gap: 2, // 絵と字の間
  line: TEXT_LOOK.line, // 字の 1 行の高さ
  font: TEXT_LOOK.caption,
  maxW: 160, // 字の入る最大の幅の既定（これより長い字は折り返す）
  minW: 64, // 枠の一番狭い幅
  minFigure: 16, // 絵の一番小さい幅と高さ
} as const

const L = ART_LOOK

// 絵と字の配置の入力: 絵の大きさ、字の入る最大の幅（枠の左右の余白を含む）、字
export interface FigureInput {
  figure: Size
  wrap: number
  caption: string
}

// 配置: 枠の大きさと、枠の左上からの絵と字の四角（字が無ければ text は null）と、字の行
export interface FigureLayout {
  size: Size
  figure: Rect
  text: Rect | null
  lines: RichLine[]
}

// 字の入る最大の幅の一番狭い値（絵の幅に余白を足した幅か、枠の一番狭い幅の広いほう）
export const minWrap = (figure: Size): number => Math.max(L.minW, figure.w + 2 * L.padX)

// 絵と字の配置
export function figureLayout({ figure, wrap, caption }: FigureInput): FigureLayout {
  const room = Math.max(wrap, minWrap(figure)) - 2 * L.padX
  const lines = caption === "" ? [] : wrapRich(caption, Math.max(room, 1), L.font, "rich")
  const textW = lines.length > 0 ? Math.max(...lines.map(l => richWidth(l, L.font))) : 0
  const w = Math.max(minWrap(figure), Math.ceil(textW) + 2 * L.padX)
  const textY = L.padY + figure.h + L.gap
  const h = L.padY + figure.h + (lines.length > 0 ? L.gap + lines.length * L.line : 0) + L.padY
  return {
    size: { w, h },
    figure: { x: (w - figure.w) / 2, y: L.padY, w: figure.w, h: figure.h },
    text: lines.length > 0 ? { x: (w - textW) / 2, y: textY, w: textW, h: lines.length * L.line } : null,
    lines,
  }
}
