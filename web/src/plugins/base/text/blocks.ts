// ブロックの並び: 文字を持つ形（箱）の中の、上から並べたブロック。間にはいつも区切り線を引く。
// ブロックは文字（文字の装飾つき）・横の寄せ・幅（無ければ中いっぱい）・折り返すか 1 行か（lines）を持つ。折り返すブロックは幅で折り返し、1 行のブロックは改行を空白として
// 1 行に並べ（字の改行はそのまま）、幅に収まらない分を行の終わりに … を付けて切る。高さに収まらない分は最後に出す行の終わりに … を付けて切る。
// ブロックの列は、幅を書いていればその幅（一番狭い列の幅より狭くはしない。中の幅より広ければ中いっぱい）で、置き場所はそのブロックの寄せに倣う。
// 寸法は形の中の幅（枠と左右の余白の内側）で受け取る。画面（BlocksView）はこの値のとおりに描く。文字の幅と折り返しは text.ts（画面でも常駐でも同じ行になる）

import { z } from "zod"
import { type BodyColumn, FULL_WIDTH } from "./caption-body"
import { graphemes } from "./graphemes"
import {
  clampRich,
  EMPTY_LINE,
  joinedRich,
  oneLineRichTruncated,
  parseRich,
  plainOf,
  plainText,
  type RichLine,
  type Run,
  richWidth,
  wrapRich,
} from "./rich"
import { SLACK } from "./text"
import { type Align, AlignSchema, bodyText, PLACE_CAPTION, TEXT_LOOK } from "./text-fields"

const L = TEXT_LOOK
// 区切り線とその上下の間の高さ
export const BLOCK_RULE = 2 * L.ruleGap + 1

// ブロックの lines: 折り返す（wrap）・1 行（single）
export const BlockLinesSchema = z.enum(["wrap", "single"])
export type BlockLines = z.output<typeof BlockLinesSchema>

// ブロックの形（AI に見せる）。文字は空にしない（空のブロックは持たない）
export const BlockSchema = z.strictObject({
  id: z.string().min(1),
  text: bodyText().min(1),
  align: AlignSchema.default("left").describe(
    "How the text is aligned in the block's column, and where the column sits",
  ),
  width: z
    .number()
    .positive()
    .optional()
    .describe("Width in pixels of the column the text wraps in. Without it, the whole inside of the shape"),
  lines: BlockLinesSchema.optional().describe(
    'How the text is laid: "wrap" wraps it at the column\'s width; "single" shows it on one line, its newlines drawn as spaces (the text keeps them), cut with … where it does not fit. Without it, wrap',
  ),
})
export type Block = z.output<typeof BlockSchema>

// ブロックの並びの、描くのに使う所（書いている間の空のブロックも描けるように、文字の空を許す）
export interface BlockLook {
  id: string
  text: string
  align: Align
  width?: number | undefined
  lines?: BlockLines | undefined
}

// ブロックの並びの名前（物の名前を出す所が使う。base の labelOf）: 最初の空白だけでないブロックの、最初の空白だけでない行（無ければ空）
export function blocksLabel(blocks: readonly BlockLook[]): string {
  for (const b of blocks)
    for (const line of parseRich(b.text, "rich-lists")) {
      const plain = plainOf(line)
      if (plain.trim() !== "") return plain
    }
  return ""
}

// ブロックの並びの文字（形の文字。base の textOf）: どのブロックの文字も装飾を外し、ブロックの間を改行でつなぐ（空のブロックは飛ばす）
export function blocksText(blocks: readonly BlockLook[]): string {
  return blocks
    .map(b => plainText(b.text, "rich-lists"))
    .filter(t => t !== "")
    .join("\n")
}

// 中の幅 inner の、ブロック b の列（幅が無いか、中より広ければ中いっぱい。least より狭くはしない）
export function blockColumn(b: Pick<BlockLook, "align" | "width">, inner: number, least: number): BodyColumn {
  const w = Math.min(inner, Math.max(b.width ?? inner, least))
  const x = b.align === "left" ? 0 : b.align === "right" ? inner - w : (inner - w) / 2
  return { x, w }
}

// 描くブロック 1 つ: 列・上からの位置・描く行（空の文字は空の行 1 つ）
export interface LaidBlock {
  id: string
  align: Align
  column: BodyColumn
  y: number
  lines: RichLine[]
}

export interface BlocksLayout {
  blocks: LaidBlock[] // 1 行でも出るブロック（上から）
  rules: number[] // 区切り線の上からの位置（線の上の間の上から。高さは BLOCK_RULE）
  height: number // 並びの高さ
  truncated: string[] // 全部は出ないブロックの id（… で切ったものと、高さに収まらず出さないもの。上から）
}

// ブロック b を列の幅で並べた行（空の文字は空の行 1 つ。1 行のブロックは、収まらない分を … で切った 1 行）と、幅で切ったか
function blockLines(b: BlockLook, column: BodyColumn): { lines: RichLine[]; truncated: boolean } {
  if (b.text === "") return { lines: [EMPTY_LINE], truncated: false }
  if (b.lines !== "single") return { lines: wrapRich(b.text, column.w, L.body, "rich-lists"), truncated: false }
  const { line, truncated } = oneLineRichTruncated(b.text, column.w, L.body, "rich-lists")
  return { lines: [line], truncated }
}

// 中の幅 inner・高さ maxH に収めたブロックの並び（収まる行まで。切れたブロックの最後の行に …、そのあとのブロックと区切り線は出さない）
export function blocksLayout(
  blocks: readonly BlockLook[],
  inner: number,
  least: number,
  maxH = Number.POSITIVE_INFINITY,
): BlocksLayout {
  const laid: LaidBlock[] = []
  const rules: number[] = []
  const truncated: string[] = []
  let y = 0
  for (const [i, b] of blocks.entries()) {
    const top = laid.length > 0 ? y + BLOCK_RULE : y
    const fits = Math.floor((maxH - top) / L.line)
    if (fits <= 0) {
      truncated.push(...blocks.slice(i).map(rest => rest.id))
      break
    }
    if (laid.length > 0) rules.push(y)
    const column = blockColumn(b, inner, least)
    const { lines: all, truncated: single } = blockLines(b, column)
    const lines = clampRich(all, fits, column.w, L.body)
    laid.push({ id: b.id, align: b.align, column, y: top, lines })
    y = top + lines.length * L.line
    if (lines.length < all.length) {
      truncated.push(...blocks.slice(i).map(rest => rest.id))
      break
    }
    if (single) truncated.push(b.id)
  }
  return { blocks: laid, rules, height: y, truncated }
}

// 1 行のブロック b を … で切らずに出す列の幅（px）。折り返すブロックと、ブロックの幅を持つ物（中を広げても列は広がらない）は 0
export function singleBlockWidth(b: BlockLook): number {
  if (b.lines !== "single" || b.width !== undefined) return 0
  return Math.ceil(richWidth(joinedRich(b.text, "rich-lists"), L.body) - SLACK)
}

// ブロックを全部出したときの並びの高さ（中の幅 inner で折り返す。ブロックが無ければ 0）
export const blocksHeight = (blocks: readonly BlockLook[], inner: number, least: number): number =>
  blocksLayout(blocks, inner, least).height

// 置いたときの文字の幅: 最初のブロックの最初の行（1 行のブロックは改行を空白でつないだ行）が PLACE_CAPTION 字まで切れずに見える幅（余白は含まない。ブロックが無ければ 0）
export function blocksPlaceWidth(blocks: readonly BlockLook[]): number {
  const first = blocks[0]
  if (!first) return 0
  let left = PLACE_CAPTION
  const shown: Run[] = []
  const line =
    first.lines === "single"
      ? joinedRich(first.text, "rich-lists")
      : (parseRich(first.text, "rich-lists")[0] ?? EMPTY_LINE)
  for (const r of line.runs) {
    const chars = graphemes(r.text).slice(0, left)
    if (chars.length === 0) break
    shown.push({ ...r, text: chars.join("") })
    left -= chars.length
  }
  return Math.ceil(richWidth({ head: line.head, runs: shown }, L.body))
}

// ブロックの列の端のうち、つかんで動かせる側（寄せの側の端は動かさない）
export const blockSides = (align: Align): readonly ("left" | "right")[] =>
  align === "left" ? ["right"] : align === "right" ? ["left"] : ["left", "right"]

// ブロック b の列の端（side）をつかんで、紙の上で dx だけ横に動かしたときの幅（中いっぱいになれば FULL_WIDTH。幅を消す）。
// 中央寄せなら両側が同じだけ縮み、左寄せなら右の端、右寄せなら左の端だけが動く
export function blockWidthAfter(
  b: Pick<BlockLook, "align" | "width">,
  inner: number,
  least: number,
  side: "left" | "right",
  dx: number,
): number | typeof FULL_WIDTH {
  const now = blockColumn(b, inner, least).w
  const grow = side === "right" ? dx : -dx
  const next = Math.round(now + (b.align === "center" ? 2 * grow : grow))
  if (next >= inner) return FULL_WIDTH
  return Math.max(next, least)
}
