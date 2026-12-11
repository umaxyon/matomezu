// 形の大きさ: 幅と高さは置いたアイテムの w・h（利用者が決める）。置いたときの幅は、キャプションが切れずに見える幅（20 字まで）。
// キャプションは 1 行で、形の真ん中に置く。文字を置ける幅は形の種類で決まる（base の外形の表の outlineTextInset と、outline.ts の pad）
import type { Size } from "../../../plugin-api"
import {
  ART_LOOK,
  captionFullWidth,
  captionTextWidth,
  captionTruncated,
  type FigureLayout,
  figureLayout,
  NOT_TRUNCATED,
  OUTLINE_RULES,
  type Outline,
  outlineTextInset,
  TEXT_LOOK,
  type Truncated,
} from "../../base"
import { SHAPE_RULES, type ShapeKind, SLANT } from "./outline"

// 形の見た目の寸法（px）。ShapeView.module.css と同じ値にする
const SHAPE_LOOK = { border: 1, ...TEXT_LOOK } as const

const L = SHAPE_LOOK
// 一番低い高さ: 上下の枠と余白と、キャプション 1 行
export const SHAPE_MIN: Size = { w: 64, h: 2 * (L.border + L.padY) + L.line }

// 文字を置く幅（左右の端からの空き）: 形の幅 w のうち、文字を置ける幅の左右の余り
function textInset(kind: ShapeKind, w: number): number {
  const rule = SHAPE_RULES[kind]
  return outlineTextInset(rule.form, w, SLANT) + rule.pad
}

// 文字の幅 text（余白は含まない）のキャプションを切らずに出す、形の幅（縦に並べる横向きの形なら高さ）
function widthFor(kind: ShapeKind, text: number): number {
  const ratio = OUTLINE_RULES[SHAPE_RULES[kind].form].textRatio
  return Math.ceil((text + 2 * (L.border + L.padX) + 2 * textInset(kind, 0)) / ratio)
}

// 置いたときの幅: キャプションが切れずに見える幅（20 字まで。一番狭くて形の size.w）
export function placedWidth(kind: ShapeKind, caption: string): number {
  return Math.max(SHAPE_RULES[kind].size.w, widthFor(kind, captionTextWidth(caption)))
}

// 形を描く値: 輪郭（線の太さの半分だけ内側に描くので、四角より 1px ずつ小さい）と、キャプションの両端の空き。
// turned なら回した輪郭（回せる形だけ）で、キャプションは縦に置くので、両端の空きは高さから決める
export function shapeLayout(kind: ShapeKind, size: Size, turned = false): { outline: Outline; inset: number } {
  const inner = { w: Math.max(size.w - 2, 0), h: Math.max(size.h - 2, 0) }
  const rule = SHAPE_RULES[kind]
  const outline = turned && rule.turned ? rule.turned.outline(inner) : rule.outline(inner, SLANT)
  return { outline, inset: textInset(kind, turned && rule.turned ? size.h : size.w) }
}

// 大きさ size で描いた形のキャプション caption が … で切れるか（ビューと同じ幅: 両端の空きと、枠と余白の内側。turned なら高さから）と、
// 切らずに出すのに要る幅（turned なら高さ）
export function shapeTruncated(kind: ShapeKind, size: Size, turned: boolean, caption: string): Truncated {
  const along = turned && SHAPE_RULES[kind].turned ? "h" : "w"
  const { inset } = shapeLayout(kind, size, turned)
  const room = size[along] - 2 * inset - 2 * (L.border + L.padX)
  if (caption === "" || !captionTruncated(caption, room)) return NOT_TRUNCATED
  const need = widthFor(kind, captionFullWidth(caption))
  return { parts: ["caption"], ...(need > size[along] ? { [along]: need } : {}) }
}

// 切らないキャプション（星形）の字の大きさと行の高さ: 字の大きさ size（無ければ形の字の大きさ）に合わせて、行の高さも同じ割合で変える
export function overflowCaptionLook(size: number | undefined): { font: number; line: number } {
  const font = size ?? TEXT_LOOK.caption.size
  return { font, line: (font * TEXT_LOOK.line) / TEXT_LOOK.caption.size }
}

// 字を外に出した形（字の置き場が outside）の並べ方: 形をピクトの大きさ figure（無ければ形の決まった大きさ）で上に描き、すぐ下にキャプションを、
// テキスト最大幅 wrap（データの w。無ければ base の ART_LOOK の maxW）で折り返して置く。寄せ captionAlign でピクトと字を一緒に寄せる（base の figureLayout）
export function outsideLayout(
  kind: ShapeKind,
  s: {
    w?: number | undefined
    props: { caption: string; figure?: Size | undefined; captionAlign?: FigureLayout["align"] | undefined }
  },
): FigureLayout {
  return figureLayout({
    figure: s.props.figure ?? SHAPE_RULES[kind].size,
    wrap: s.w ?? ART_LOOK.maxW,
    caption: s.props.caption,
    align: s.props.captionAlign ?? "center",
  })
}
