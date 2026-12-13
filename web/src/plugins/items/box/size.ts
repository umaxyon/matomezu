// 箱の大きさと中身の並び: 幅と高さは置いたアイテムの w・h（利用者が決める）。中身はブロックの並び（base の blocksLayout）で、高さに収まる行だけ出す。
// 箱は枠と余白の内側の大きさを渡す。文字の幅と折り返しは base の text で計算するので、画面でも常駐でも同じ行になる。画面（BoxView）はこの値のとおりに描く
import type { Size } from "../../../plugin-api"
import {
  type Block,
  blocksHeight,
  blocksLayout,
  blocksPlaceWidth,
  NOT_TRUNCATED,
  type PartRect,
  richWidth,
  type ShownLines,
  singleBlockWidth,
  TEXT_LOOK,
  type Truncated,
} from "../../base"
// ブロックの並びを置く縦の位置
export const VALIGNS = ["top", "middle", "bottom"] as const
export type VAlign = (typeof VALIGNS)[number]

// 描く縦の位置: 書いていなければ自動（ブロックが 1 つまでで子も無ければ真ん中、あれば上）。子がある間は真ん中を上として描く（子の領域に重ねない）
export function vAlignOf(vAlign: VAlign | undefined, blocks: readonly Block[], hasChildren: boolean): VAlign {
  const v = vAlign ?? (blocks.length <= 1 && !hasChildren ? "middle" : "top")
  return hasChildren && v === "middle" ? "top" : v
}

// 箱の見た目の寸法（px）。BoxView.module.css と同じ値にする。文字の寸法は形で共通（base の TEXT_LOOK）
export const BOX_LOOK = { border: 1, ...TEXT_LOOK } as const

const L = BOX_LOOK
const PAD_Y = 2 * (L.border + L.padY) // 上下の枠と余白
const HEAD = PAD_Y + L.line // 上下の枠と余白と、1 行

export const BOX_SIZE: Size = { w: 64, h: 64 } // 置いたときの一番小さい大きさ（中身の無い箱の大きさ）
export const BOX_MIN: Size = { w: 64, h: HEAD } // 一番狭い幅と、一番低い高さ（1 行）

// 箱の中の幅（枠と左右の余白の内側）
const boxInnerWidth = (w: number) => w - 2 * (L.border + L.padX)
// ブロックの列の一番狭い幅（一番狭い箱の中の幅）
const BLOCK_LEAST = boxInnerWidth(BOX_MIN.w)

// 大きさ size の箱の、ブロックを収める所: 中の幅・列の一番狭い幅・高さ（上下の枠と余白の内側）
export const boxTextArea = (size: Size): { inner: number; least: number; maxH: number } => ({
  inner: boxInnerWidth(size.w),
  least: BLOCK_LEAST,
  maxH: size.h - PAD_Y,
})

// 置いたときの幅: 最初のブロックの最初の行が PLACE_CAPTION 字まで切れずに見える幅（一番狭くて BOX_SIZE の幅）
export function placedWidth(blocks: readonly Block[]): number {
  return Math.max(BOX_SIZE.w, blocksPlaceWidth(blocks) + 2 * (L.border + L.padX))
}

// ブロックを全部出す高さ（幅 w の箱で折り返す。ブロックが無い箱でも 1 行ぶん。内包ボックスの子の領域は、ブロックがあれば、並びが上ならこの下から、下ならこの上まで）
export const headHeight = (blocks: readonly Block[], w: number): number =>
  PAD_Y + Math.max(L.line, blocksHeight(blocks, boxInnerWidth(w), BLOCK_LEAST))

// 置いたときの高さ: ブロックが全部見える高さ（一番低くて BOX_SIZE の高さ）
export const placedHeight = (blocks: readonly Block[], w: number): number => Math.max(BOX_SIZE.h, headHeight(blocks, w))

// 大きさ size の箱の、ブロックごとの描いた行（ビューと同じ並べ方。出ないブロックは入れない）
export function boxShownLines(blocks: readonly Block[], size: Size): ShownLines[] {
  const { inner, least, maxH } = boxTextArea(size)
  return blocksLayout(blocks, inner, least, maxH).blocks.map(b => ({ part: b.id, lines: b.lines }))
}

// 大きさ size の箱の、文字が全部は出ないブロック（ビューと同じ並べ方）と、全部を出すのに要る大きさ:
// 高さは今の幅でブロックを全部出す高さ、幅は … で切れた 1 行のブロック（自分の幅を持たない物）を切らずに出す幅
export function boxTruncated(blocks: readonly Block[], size: Size): Truncated {
  const { inner, least, maxH } = boxTextArea(size)
  const parts = blocksLayout(blocks, inner, least, maxH).truncated
  if (parts.length === 0) return NOT_TRUNCATED
  const h = headHeight(blocks, size.w)
  const singles = blocks.filter(b => parts.includes(b.id)).map(singleBlockWidth)
  const w = Math.max(0, ...singles) + 2 * (L.border + L.padX)
  return { parts, ...(w > size.w ? { w } : {}), ...(h > size.h ? { h } : {}) }
}

// 大きさ size の箱の、ブロックごとの字の在る所（箱の左上から。ビューと同じ並べ方・縦の位置・寄せ。幅は描いた一番長い行まで。出ないブロックは入れない）。
// AI に見せる重なりが見る
export function boxPartRects(blocks: readonly Block[], size: Size, vAlign: VAlign): PartRect[] {
  const { inner, least, maxH } = boxTextArea(size)
  const laid = blocksLayout(blocks, inner, least, maxH)
  const top = L.border + L.padY
  const y0 = vAlign === "top" ? top : vAlign === "middle" ? top + (maxH - laid.height) / 2 : top + maxH - laid.height
  return laid.blocks.map(b => {
    const w = Math.min(b.column.w, Math.max(0, ...b.lines.map(line => richWidth(line, L.body))))
    const free = b.column.w - w
    const dx = b.align === "left" ? 0 : b.align === "right" ? free : free / 2
    return {
      part: b.id,
      rect: { x: L.border + L.padX + b.column.x + dx, y: y0 + b.y, w, h: b.lines.length * L.line },
    }
  })
}
