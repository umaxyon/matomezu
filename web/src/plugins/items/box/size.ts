// 箱の大きさと中身の並び: 幅と高さは置いたアイテムの w・h（利用者が決める）。中身はブロックの並び（base の blocksLayout）で、高さに収まる行だけ出す。
// 箱は枠と余白の内側の大きさを渡す。文字の幅と折り返しは base の text で計算するので、画面でも常駐でも同じ行になる。画面（BoxView）はこの値のとおりに描く
import type { Size } from "../../../plugin-api"
import {
  type Block,
  type BlockLook,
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
export function vAlignOf(vAlign: VAlign | undefined, blocks: readonly BoxBlock[], hasChildren: boolean): VAlign {
  const v = vAlign ?? (blocks.length <= 1 && !hasChildren ? "middle" : "top")
  return (hasChildren || blocks.some(b => b.vAlign)) && v === "middle" ? "top" : v
}

// 箱の見た目の寸法（px）。BoxView.module.css と同じ値にする。文字の寸法は形で共通（base の TEXT_LOOK）
export const BOX_LOOK = { border: 1, ...TEXT_LOOK } as const

const L = BOX_LOOK
const PAD_Y = 2 * (L.border + L.padY) // 上下の枠と余白
const HEAD = PAD_Y + L.line // 上下の枠と余白と、1 行

export const BOX_SIZE: Size = { w: 64, h: 64 } // 置いたときの一番小さい大きさ（中身の無い箱の大きさ）
export const BOX_MIN: Size = { w: 64, h: HEAD } // 一番狭い幅と、一番低い高さ（1 行）

export const BLOCK_POSITIONS = ["top", "bottom"] as const
export type BlockPosition = (typeof BLOCK_POSITIONS)[number]
export type BoxBlock = Block & { vAlign?: BlockPosition | undefined }
export const BOX_ICON_SIDE = 24
type TextProps = {
  icon?: string | undefined
  textPadding?: "standard" | "compact" | undefined
  fillMode?: "filled" | "outline" | undefined
  outlineWidth?: number | undefined
  vAlign?: VAlign | undefined
}

// 枠の外から文字の行まで。狭いときも枠の内側に 1px は残す
export function textInsets(props: TextProps = {}) {
  const border = props.fillMode === "outline" ? (props.outlineWidth ?? 1) : L.border
  return props.textPadding === "compact"
    ? { x: 5, y: Math.max(3, border + 1) }
    : { x: L.border + L.padX, y: L.border + L.padY }
}

function iconOffset(block: Pick<BoxBlock, "vAlign"> | undefined, props?: TextProps) {
  return props?.icon && block && blockPosition(block, props.vAlign) === "top" ? BOX_ICON_SIDE : 0
}

// つまみで幅を変えるときはそのブロックの列に使える範囲を返す。
export const boxTextArea = (size: Size, props?: TextProps, block?: BoxBlock) => {
  const offset = iconOffset(block, props)
  const { x, y } = textInsets(props)
  return { inner: size.w - 2 * x - offset, least: BOX_MIN.w - 2 * x - offset, maxH: size.h - 2 * y }
}

export function placedWidth(blocks: readonly BoxBlock[], props?: TextProps): number {
  return Math.max(BOX_SIZE.w, blocksPlaceWidth(blocks) + iconOffset(blocks[0], props) + 2 * textInsets(props).x)
}

type Positioned = BlockLook & Pick<BoxBlock, "vAlign">
export function blockPosition(block: Pick<BoxBlock, "vAlign">, vAlign?: VAlign): BlockPosition {
  return (block.vAlign ?? vAlign) === "bottom" ? "bottom" : "top"
}
export function blockGroups<T extends Positioned>(blocks: readonly T[], vAlign?: VAlign) {
  const top: T[] = []
  const bottom: T[] = []
  for (const b of blocks) (blockPosition(b, vAlign) === "bottom" ? bottom : top).push(b)
  return { top, bottom }
}

// 同じ側だけに区切り線を引く。上から収め、残った高さの下端に下の並びを置く。
// 高さを測るときは空きを入れない。個別指定がないときは並び全体を寄せる。
export function boxLayout(
  blocks: readonly Positioned[],
  inner: number,
  least: number,
  maxH: number,
  props?: TextProps,
) {
  if (!props?.icon && !blocks.some(b => b.vAlign)) return blocksLayout(blocks, inner, least, maxH)
  const { top, bottom } = blockGroups(blocks, props?.vAlign)
  // 絵の右に上の列を置く。下の列には左右いっぱいを使う。
  const dx = iconOffset({ vAlign: "top" }, props)
  const a = blocksLayout(top, inner - dx, least - dx, maxH)
  if (dx) for (const block of a.blocks) block.column.x += dx
  const used = Math.max(a.height, dx - textInsets(props).y)
  const b = blocksLayout(bottom, inner, least, Math.max(0, maxH - used))
  const height = Number.isFinite(maxH) ? maxH : used + b.height
  const offset = height - b.height
  return {
    height,
    blocks: [...a.blocks, ...b.blocks.map(block => ({ ...block, y: offset + block.y }))],
    rules: [...a.rules, ...b.rules.map(y => offset + y)],
    truncated: [...a.truncated, ...b.truncated],
  }
}

export function headHeight(blocks: readonly BoxBlock[], w: number, props?: TextProps) {
  const { inner, least } = boxTextArea({ w, h: 0 }, props)
  return 2 * textInsets(props).y + Math.max(L.line, boxLayout(blocks, inner, least, Infinity, props).height)
}

export const placedHeight = (blocks: readonly BoxBlock[], w: number, props?: TextProps): number =>
  Math.max(BOX_SIZE.h, headHeight(blocks, w, props))

// 大きさ size の箱の、ブロックごとの描いた行（ビューと同じ並べ方。出ないブロックは入れない）
export function boxShownLines(blocks: readonly BoxBlock[], size: Size, props?: TextProps): ShownLines[] {
  const { inner, least, maxH } = boxTextArea(size, props)
  return boxLayout(blocks, inner, least, maxH, props).blocks.map(b => ({ part: b.id, lines: b.lines }))
}

// 大きさ size の箱の、文字が全部は出ないブロック（ビューと同じ並べ方）と、全部を出すのに要る大きさ:
// 高さは今の幅でブロックを全部出す高さ、幅は … で切れた 1 行のブロック（自分の幅を持たない物）を切らずに出す幅
export function boxTruncated(blocks: readonly BoxBlock[], size: Size, props?: TextProps): Truncated {
  const { inner, least, maxH } = boxTextArea(size, props)
  const parts = boxLayout(blocks, inner, least, maxH, props).truncated
  if (parts.length === 0) return NOT_TRUNCATED
  const h = headHeight(blocks, size.w, props)
  const singles = blocks.filter(b => parts.includes(b.id)).map(b => singleBlockWidth(b) + iconOffset(b, props))
  const w = Math.max(0, ...singles) + 2 * textInsets(props).x
  return { parts, ...(w > size.w ? { w } : {}), ...(h > size.h ? { h } : {}) }
}

// 大きさ size の箱の、ブロックごとの字の在る所（箱の左上から。ビューと同じ並べ方・縦の位置・寄せ。幅は描いた一番長い行まで。出ないブロックは入れない）。
// AI に見せる重なりが見る
export function boxPartRects(blocks: readonly BoxBlock[], size: Size, vAlign: VAlign, props?: TextProps): PartRect[] {
  const { inner, least, maxH } = boxTextArea(size, props)
  const laid = boxLayout(blocks, inner, least, maxH, props)
  const top = textInsets(props).y
  const y0 = vAlign === "top" ? top : vAlign === "middle" ? top + (maxH - laid.height) / 2 : top + maxH - laid.height
  return laid.blocks.map(b => {
    const w = Math.min(b.column.w, Math.max(0, ...b.lines.map(line => richWidth(line, L.body))))
    const free = b.column.w - w
    const dx = b.align === "left" ? 0 : b.align === "right" ? free : free / 2
    return {
      part: b.id,
      rect: { x: textInsets(props).x + b.column.x + dx, y: y0 + b.y, w, h: b.lines.length * L.line },
    }
  })
}
