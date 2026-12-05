// チケットスクリーンが見せるアンサーシート: チケットのワーカーブックに今在るクエスチョンの、取り下げていないシートとアンサー控え（サブミットした物）を、チケット履歴の行と同じ時間の並びに入れる
import { type Book, findBinder, NO_BINDER, NO_BOOK } from "../../../plugin-api"
import { type AnswerReceipt, type AnswerSheet, askedStateOf, type SheetOrReceipt } from "../../base"
import type { HistoryRow } from "./view"

// 履歴に出すシート 1 件: シートかアンサー控え（取り下げていない物）と、その様子と、そのクエスチョン（バインダ）の名前
export interface SheetBubble {
  sheet: SheetOrReceipt
  state: keyof typeof SHEET_STATES
  title: string
}

// シート sheets とアンサー控え receipts のうち、ブック book（チケットのワーカーブック）に今在るクエスチョンの、取り下げていない物
export function sheetBubbles(
  sheets: readonly AnswerSheet[],
  receipts: readonly AnswerReceipt[],
  book: Book | typeof NO_BOOK,
): SheetBubble[] {
  if (book === NO_BOOK) return []
  return [...sheets, ...receipts].flatMap((sheet): SheetBubble[] => {
    const state = askedStateOf(sheet)
    if (state === "withdrawn" || sheet.book !== book.id) return []
    const binder = findBinder(book, sheet.binder)
    return binder === NO_BINDER ? [] : [{ sheet, state, title: binder.title }]
  })
}

// シートの様子の文言（取り下げたシートは出さない）
export const SHEET_STATES = {
  answering: "Answering",
  submitted: "Submitted",
  cancelled: "Cancelled",
} as const

// 履歴の並びの 1 つ: チケット履歴の行か、シート。at はその時点（シートは開いた時点）
export type TimelineEntry =
  | { kind: "row"; id: string; at: string; row: HistoryRow }
  | { kind: "sheet"; id: string; at: string; bubble: SheetBubble }

// 新しい順の行 rows に、シート bubbles を開いた時点の位置に入れた並び（同じ時点なら行が先）
export function timelineOf(rows: readonly HistoryRow[], bubbles: readonly SheetBubble[]): TimelineEntry[] {
  const sheets = [...bubbles]
    .sort((a, b) => (a.sheet.openedAt < b.sheet.openedAt ? 1 : a.sheet.openedAt > b.sheet.openedAt ? -1 : 0))
    .map((bubble): TimelineEntry => ({ kind: "sheet", id: bubble.sheet.id, at: bubble.sheet.openedAt, bubble }))
  const out: TimelineEntry[] = []
  let i = 0
  for (const row of rows) {
    while (i < sheets.length && (sheets[i] as TimelineEntry).at > row.at) out.push(sheets[i++] as TimelineEntry)
    out.push({ kind: "row", id: row.id, at: row.at, row })
  }
  return [...out, ...sheets.slice(i)]
}
