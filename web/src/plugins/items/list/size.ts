// リストの大きさと行の並び: 幅と高さは置いたアイテムの w・h（利用者が決める。行が増えても伸びない。入らない行はリストの中でスクロールする）。
// 上にキャプションの見出し（1 行）、その下の台紙に行を 1 枚ずつのカードとして並べ（台紙の内側に余白、行の間に隙間）、最後に行を足す「＋」の行（角の丸いボタン）。
// 行の高さは、本文を何行分見せるか（行数）で決める。行が行数（lines）を持てばその行数（本文の量によらない。ドラッグとそろえるボタンが書く）。
// 持たない行はそろえる: 行数を持たない行の本文の折り返した行数のうち一番多い数と PLACE_LINES の小さい方（本文の無い行も同じ高さ）。収まらない本文は … で切る。
// 文字の幅と折り返しは base の text で計算するので、画面でも常駐でも同じ行になる。画面（ListView）はこの値のとおりに描く
import type { Size } from "../../../plugin-api"
import {
  bodyHeight,
  bodyLines,
  captionFullWidth,
  captionTextWidth,
  captionTruncated,
  clampRich,
  NOT_TRUNCATED,
  ownedPiece,
  PLACE_LINES,
  type RichLine,
  type ShownLines,
  TEXT_LOOK,
  type Truncated,
  wrapRich,
} from "../../base"
import type { ListRow } from "./list"

// リストの見た目の寸法（px。どのテーマでも同じ）。ListView.module.css と同じ値にする。文字の寸法は形で共通（base の TEXT_LOOK）
const LIST_LOOK = {
  border: 1,
  padX: TEXT_LOOK.padX, // 見出しの左右の余白
  padY: TEXT_LOOK.padY, // 見出しの上下の余白
  line: TEXT_LOOK.line,
  ruleGap: TEXT_LOOK.ruleGap,
  inset: 8, // 台紙の内側の余白（行のカードの左右と、最初の行の上）
  gap: 6, // 行のカードの間の隙間（行の下に取る）
  rowPadX: 12, // 行のカードの左右の余白
  rowPadY: 8, // 行のカードの上下の余白
  check: 14, // チェックの印の大きさ
  checkGap: 8, // チェックの印と行の文字の間
  add: 32, // 「＋」の行の高さ（上下 4px の空きと、24px のボタン）
  bottom: 4, // 行の並びと下辺の間の余白（押すとリストが選ばれ、下のつまみで広げられる）
} as const

const L = LIST_LOOK
const HEAD = 2 * L.padY + L.line + 1 // 見出し（キャプション 1 行）と、その下の線
const EMPTY_ROW = 2 * L.rowPadY + L.line // 本文を出さない行のカード（キャプション 1 行）

export const LIST_SIZE: Size = { w: 240, h: 2 * L.border + HEAD + L.inset + 3 * (EMPTY_ROW + L.gap) + L.add + L.bottom } // 置いたときの幅の下限と、置いたときの高さ（行 3 つぶんの空き）
export const LIST_MIN: Size = { w: 64, h: 2 * L.border + HEAD + L.inset + L.add + L.bottom } // 一番狭い幅と、一番低い高さ（見出しと「＋」の行）

export interface RowLayout {
  lines: number // 本文を見せる行数
  height: number // 行のカードの高さ（下の隙間は含まない）
  body: RichLine[] // 描く本文の行（装飾の区切りの並び。行数で切る。本文が無ければ空）
  width: number // 本文を折り返した幅（画面は本文をこの幅で描く。縦のスクロールバーが場所を取っても、狭めない）
  rule: boolean // 区切り線を引くか
  full: number // 本文を全部出す行数（MAX_ROW_LINES まで。本文が無ければ 0）
}

export const MAX_ROW_LINES = 50 // 行に持たせる行数の上限

// 本文を lines 行分見せる行のカードの高さ（本文を見せるなら区切り線の高さも取る。base のキャプションと本文）
export const rowHeight = (lines: number): number => EMPTY_ROW + bodyHeight(lines, true)

// 行の高さ height に一番近い行数（0 から MAX_ROW_LINES）。ドラッグで高さを変えるとき
export const linesFor = (height: number): number => Math.min(MAX_ROW_LINES, bodyLines(height - EMPTY_ROW, true))

// 行の行数の書き換え（そろえるボタンと AI の row-lines-set）: 決めた行数（全部の行が同じ高さ）、"max"（全部の行を本文の一番長い行が全部見える行数に）、
// "fit"（行ごとに、その行の本文が全部見える行数に。高さは行ごとに違う）、null（行数を消し、行数を持たない行の決まりでそろえる）
export type RowsLines = number | "max" | "fit" | null

// 行の文字を置ける幅（チェックリストならチェックの印の分を除く）
const textWidthOf = (w: number, checklist: boolean) =>
  w - 2 * (L.border + L.inset + L.rowPadX) - (checklist ? L.check + L.checkGap : 0)

// 幅 w のリストの行ごとの本文の折り返し
const wrapAll = (rows: readonly ListRow[], inner: number) =>
  rows.map(r => (r.props.body === "" ? [] : wrapRich(r.props.body, inner, TEXT_LOOK.body, "rich-heads")))

// 書き換え all を当てたときの、行ごとの行数（行数を持たない行は undefined。all が無ければ行の持つ行数のまま）
export function rewrittenLines(
  rows: readonly ListRow[],
  w: number,
  checklist: boolean,
  all: RowsLines | undefined,
): (number | undefined)[] {
  if (all === undefined) return rows.map(r => r.props.lines)
  if (all === null) return rows.map(() => undefined)
  if (typeof all === "number") return rows.map(() => all)
  const counts = wrapAll(rows, textWidthOf(w, checklist)).map(b => Math.min(b.length, MAX_ROW_LINES))
  return all === "fit" ? counts : rows.map(() => Math.max(0, ...counts))
}

// 幅 w のリストに描く行の並び。all を渡せば、行の持つ行数の代わりにそれを当てて決める（そろえるボタンの下書き）
export function listLayout(rows: readonly ListRow[], w: number, checklist: boolean, all?: RowsLines): RowLayout[] {
  const inner = textWidthOf(w, checklist)
  const wrapped = wrapAll(rows, inner)
  const own = rewrittenLines(rows, w, checklist, all)
  const counts = wrapped.filter((_, i) => own[i] === undefined).map(b => b.length)
  const auto = Math.min(Math.max(0, ...counts), PLACE_LINES)
  return rows.map((r, i) => {
    const lines = own[i] ?? auto
    const body = wrapped[i] ?? []
    return {
      lines,
      height: rowHeight(lines),
      body: body.length > 0 && lines > 0 ? clampRich(body, lines, inner, TEXT_LOOK.body) : [],
      rule: r.props.rule && body.length > 0 && lines > 0,
      width: inner,
      full: Math.min(body.length, MAX_ROW_LINES),
    }
  })
}

// 中身に合わせた高さ: 見出しと、行のカードを全部と、「＋」の行（addButton を切っていても、行が 0 なら出す）が入る高さ（幅 w のとき）
export function listFitHeight(
  rows: readonly ListRow[],
  w: number,
  props: { checklist: boolean; addButton: boolean },
): number {
  const heights = listLayout(rows, w, props.checklist).reduce((sum, r) => sum + r.height + L.gap, 0)
  const add = props.addButton || rows.length === 0 ? L.add : 0
  return 2 * L.border + HEAD + L.inset + heights + add + L.bottom
}

// キャプションが PLACE_CAPTION 字まで切れずに見える幅（超えるなら、その字数と … が見える幅。一番狭くて LIST_MIN の幅）
export function listCaptionWidth(caption: string): number {
  return Math.max(LIST_MIN.w, captionTextWidth(caption) + 2 * (L.border + L.padX))
}

// 大きさ size で描いたリスト list の、行ごとの本文の描いた行（ビューと同じ並べ方。… で切った物はそのまま。キャプションは 1 行で折り返さない）
export function listShownLines(
  list: { props: { checklist: boolean }; children?: readonly ListRow[] },
  size: Size,
): ShownLines[] {
  const rows = list.children ?? []
  return listLayout(rows, size.w, list.props.checklist).flatMap((one, i) => {
    const row = rows[i]
    return row && one.body.length > 0 ? [{ part: ownedPiece(row.id, "body"), lines: one.body }] : []
  })
}

// 大きさ size で描いたリスト list の、文字が全部は出ない所（ビューと同じ並べ方）と、キャプションと行のキャプションを … で切らずに出す幅。
// 行の本文は外の大きさでは直らない（row-lines-set の truncatedFix が、切れた行の高さを直す）
export function listTruncated(
  list: { props: { caption: string; checklist: boolean }; children?: readonly ListRow[] },
  size: Size,
): Truncated {
  const { caption, checklist } = list.props
  const rows = list.children ?? []
  const frame = 2 * (L.border + L.padX)
  const rowSides = size.w - textWidthOf(size.w, checklist)
  const layout = listLayout(rows, size.w, checklist)
  const captions = [
    ...(caption !== "" && captionTruncated(caption, size.w - frame)
      ? [{ part: "caption", w: captionFullWidth(caption) + frame }]
      : []),
    ...rows.flatMap(r =>
      r.props.caption !== "" && captionTruncated(r.props.caption, size.w - rowSides)
        ? [{ part: ownedPiece(r.id, "caption"), w: captionFullWidth(r.props.caption) + rowSides }]
        : [],
    ),
  ]
  const bodies = rows.filter((_, i) => {
    const one = layout[i]
    return one !== undefined && one.full > one.lines
  })
  if (captions.length + bodies.length === 0) return NOT_TRUNCATED
  const w = Math.max(0, ...captions.map(c => c.w))
  return {
    parts: [...captions.map(c => c.part), ...bodies.map(r => ownedPiece(r.id, "body"))],
    ...(w > size.w ? { w } : {}),
  }
}

// 置いたときの幅: キャプションが見える幅（listCaptionWidth）と、LIST_SIZE の幅の大きい方
export const placedListWidth = (caption: string): number => Math.max(LIST_SIZE.w, listCaptionWidth(caption))
