// シェイプの大きさ: 絵は決まった大きさで上の真ん中に置き、キャプション（文字の装飾を読む）は絵の足元に、形の幅で折り返して真ん中に置く。
// 変えられるのは幅だけ（キャプションを折り返す幅）。高さは絵とキャプションの行数から決まる
import type { Rect, Size } from "../../../core/geom"
import { type RichLine, richWidth, wrapRich } from "../text/rich"
import { captionTextWidth, TEXT_LOOK } from "../text/text-fields"
import type { Picture } from "./picture"

// 寸法（px）。ArtView.module.css と同じ値にする
export const ART_LOOK = {
  padY: 4, // 上下の余白
  padX: 4, // キャプションの左右の余白
  gap: 2, // 絵とキャプションの間
  line: TEXT_LOOK.line, // キャプションの 1 行の高さ
  font: TEXT_LOOK.caption,
  maxW: 160, // 置いたときの幅の上限（これより長いキャプションは折り返す）
} as const

const L = ART_LOOK

// 一番狭い幅: 絵の幅に余白を足した幅か 64px の広いほう
export const minWidth = (p: Picture): number => Math.max(64, p.size.w + 2 * L.padX)

// 置いたときの幅: キャプションが 1 行で見える幅（一番狭くて minWidth、広くて maxW）
const placedWidth = (p: Picture, caption: string): number =>
  Math.min(L.maxW, Math.max(minWidth(p), captionTextWidth(caption) + 2 * L.padX))

// 幅 w でのキャプションの行
export const captionLines = (caption: string, w: number): RichLine[] =>
  caption === "" ? [] : wrapRich(caption, Math.max(w - 2 * L.padX, 1), L.font, "rich")

// 大きさ size で描いたキャプションの字の在る所（形の左上から。折り返した行の、真ん中にそろえた字の範囲）。キャプションが無ければ null
export function captionRect(p: Picture, caption: string, size: Size): Rect | null {
  const lines = captionLines(caption, size.w)
  if (lines.length === 0) return null
  const w = Math.max(...lines.map(l => richWidth(l, L.font)))
  return { x: (size.w - w) / 2, y: L.padY + p.size.h + L.gap, w, h: lines.length * L.line }
}

// 幅 w の高さ
export function artHeight(p: Picture, caption: string, w: number): number {
  const lines = captionLines(caption, w).length
  return L.padY + p.size.h + (lines > 0 ? L.gap + lines * L.line : 0) + L.padY
}

// 置いたシェイプの大きさ（w が無ければ置いたときの幅。高さはいつも中身から決める）
export function artSize(p: Picture, caption: string, w: number | undefined): Size {
  const width = Math.max(w ?? placedWidth(p, caption), minWidth(p))
  return { w: width, h: artHeight(p, caption, width) }
}
