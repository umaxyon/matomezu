import { pagesOf } from "../../../core/book"
import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import { slideIsBackground } from "../../../core/def/page-type"
import type { Point } from "../../../core/geom"
import { type ItemPage, slideOf } from "../../../core/placed"
import type { StageLineup } from "../../../core/schema/book"
import { settingsAt, settingValue } from "../book-settings"
import { growOf, NO_GROW, pageArea, paperSize, slideOffsetOf } from "../place/grow"
import { NO_SIZE } from "../place/placed"
import { slideScaleOf } from "../place/slide-scale"
import type { PrintSheets, SheetPurpose } from "."
import { crossingShapes, filledSheets, sheetKey } from "./filled"
import type { PreviewedEntry } from "./previewed"
import { type BackgroundPrint, PRINT_PREVIEW_BACKGROUND, PRINT_PREVIEW_FLOW, PRINT_PREVIEW_ORDER } from "./settings"
import { arrangeSheets, type PageSheets, type SheetLayout } from "./sheets"

// 背景の印刷の設定が background のときの、ページ page の印刷区画（purpose は数える物。印刷に並べる並べ方か、ステージに描く並べ方か）: プレゼンテーションの printSheets があればそれ、無ければ形の位置から（中身が入るだけ並べた数。base の pageArea と filledSheets。
// 載っている印刷区画を判定できないタイプは filled が null で、どの印刷区画も載っているとして扱う）
export function sheetsOfPage(
  catalog: CoreCatalog,
  page: ItemPage,
  background: BackgroundPrint,
  purpose: SheetPurpose = "print",
): (Omit<PrintSheets, "filled"> & { filled: ReadonlySet<string> | null }) | null {
  const type = pageType(catalog, page.type)
  const own = catalog.presentations.get(type.presentation)?.printSheets
  const sheets = own
    ? own(catalog, page, { setting: settingsAt(catalog, page), grow: growOf(catalog, page), purpose })
    : (() => {
        const area = pageArea(catalog, page)
        return { columns: area.columns, rows: area.rows, filled: filledSheets(catalog, page) }
      })()
  // 背景を「必ず」印刷するなら、背景を持つタイプのページは、中身が無くても、どの印刷区画も載っているとする（背景は、載っている印刷区画に敷く）。
  // 可変ページは、中身の外枠の外にある背景も入るだけ、右・下へ印刷区画を増やして数える
  if (sheets && slideIsBackground(type) && background === "always")
    return { ...backgroundCovered(catalog, page, sheets), filled: null }
  return sheets
}

// 印刷区画 sheets を、ページの slide の形（背景）がすべて入るだけ、右・下へ増やした物（可変ページでなければそのまま）
function backgroundCovered<S extends Omit<PrintSheets, "filled">>(catalog: CoreCatalog, page: ItemPage, sheets: S): S {
  const paper = paperSize(catalog, page)
  if (growOf(catalog, page) === NO_GROW) return sheets
  const offset = slideOffsetOf(catalog, page)
  let columns = sheets.columns
  let rows = sheets.rows
  for (const s of slideOf(page)) {
    const sized = slideScaleOf(catalog, s)
    if (sized === NO_SIZE) continue
    const size = sized.outer
    columns = Math.max(columns, Math.ceil((s.x + offset.x + size.w) / paper.w - 1e-9))
    rows = Math.max(rows, Math.ceil((s.y + offset.y + size.h) / paper.h - 1e-9))
  }
  return { ...sheets, columns, rows }
}

// 描いて測ってから決める印刷区画の数: ページの id → 測った行の数（測っている途中なら pending。そのページはまだ並べない）。
// 測るプレゼンテーション（プレゼンテーションのビューの printMeasure）のページだけが入る
export type MeasuredSheets = ReadonlyMap<string, number | "pending">

// ステージエントリの並び entry の各ページの印刷区画。measured にあるページは、測った数（1 列）
function pageSheetsOf(
  catalog: CoreCatalog,
  entry: StageLineup,
  background: BackgroundPrint,
  measured: MeasuredSheets,
): PageSheets[] {
  return pagesOf(entry).flatMap(page => {
    const paper = paperSize(catalog, page)
    // 測るページは測った数（測っている途中と、測って何も無ければ並べない）
    const rows = measured.get(page.id)
    if (rows !== undefined) return rows === "pending" || rows === 0 ? [] : [{ page: page.id, paper, columns: 1, rows }]
    const sheets = sheetsOfPage(catalog, page, background)
    return sheets ? [{ page: page.id, paper, columns: sheets.columns, rows: sheets.rows }] : []
  })
}

// ステージエントリの並び entry の可変ページで、印刷区画の境目をまたぐ形（ページの id と、またぐ形・印刷区画より大きい形の id。どちらも無いページは入れない）。
// 調べるのは、またいだ形を直してもらうタイプ（ページのタイプの printCrossing が ask）のページだけ
export function entryCrossings(
  catalog: CoreCatalog,
  entry: StageLineup,
): { page: string; crossing: readonly string[]; oversized: readonly string[] }[] {
  return pagesOf(entry).flatMap(page => {
    if (pageType(catalog, page.type).printCrossing !== "ask" || growOf(catalog, page) === NO_GROW) return []
    const found = crossingShapes(catalog, page)
    return found.crossing.length + found.oversized.length > 0 ? [{ page: page.id, ...found }] : []
  })
}

// ステージエントリの並び entry に、印刷区画の境目をまたぐ形があるか（あれば印刷プレビューを開かず、直してもらう）
export const hasCrossing = (catalog: CoreCatalog, entry: StageLineup): boolean =>
  entryCrossings(catalog, entry).some(c => c.crossing.length > 0)

// 印刷プレビューで開いているステージエントリ previewed を、その印刷プレビューの設定の項目のとおりに並べる（何も載っていない印刷区画は並べない。何も載っていないページは並べない）。
// measured にあるページは測った数だけ並べる（測った印刷区画には、どれも何か載っている）
export function entrySheets(
  catalog: CoreCatalog,
  previewed: Pick<PreviewedEntry, "id" | "lineup" | "holder">,
  measured: MeasuredSheets = new Map(),
): SheetLayout {
  const pages = pagesOf(previewed)
  const background = settingValue(catalog, previewed.holder, PRINT_PREVIEW_BACKGROUND)
  const filled = new Map(
    pages.filter(p => !measured.has(p.id)).map(p => [p.id, sheetsOfPage(catalog, p, background)?.filled ?? null]),
  )
  return arrangeSheets(pageSheetsOf(catalog, previewed, background, measured), {
    flow: settingValue(catalog, previewed.holder, PRINT_PREVIEW_FLOW),
    order: settingValue(catalog, previewed.holder, PRINT_PREVIEW_ORDER),
    shown: (page, column, row) => measured.has(page) || (filled.get(page)?.has(sheetKey(column, row)) ?? true),
  })
}

// ページ page を columns 列 × rows 行に区切ったうち、ステージに描く並べ方で何も載っていない印刷区画（ビューが暗くする。
// 改ページなど印刷のときだけの並べ直しの前で数えるので、画面に見える物と合う。判定できないタイプなら空）
export function unprintedSheets(
  catalog: CoreCatalog,
  page: ItemPage,
  background: BackgroundPrint,
  columns: number,
  rows: number,
): { column: number; row: number }[] {
  const filled = sheetsOfPage(catalog, page, background, "screen")?.filled
  if (!filled) return []
  return Array.from({ length: columns * rows }, (_, i) => ({
    column: i % columns,
    row: Math.floor(i / columns),
  })).filter(c => !filled.has(sheetKey(c.column, c.row)))
}

// ページ page の初めの位置で、表示領域の左上に置く紙の点: ステージに描く並べ方で何か載っている印刷区画の、いちばん左の列と
// いちばん上の行の左上（unprintedSheets が暗くしない所）。載っている印刷区画を判定できないタイプ・何も載っていないページなら紙の左上
export function startOf(catalog: CoreCatalog, page: ItemPage, background: BackgroundPrint): Point {
  const paper = paperSize(catalog, page)
  const sheets = sheetsOfPage(catalog, page, background, "screen")
  const filled = sheets?.filled
  if (!paper || !sheets || !filled || filled.size === 0) return { x: 0, y: 0 }
  let column = sheets.columns
  let row = sheets.rows
  for (let c = 0; c < sheets.columns; c++)
    for (let r = 0; r < sheets.rows; r++)
      if (filled.has(sheetKey(c, r))) {
        column = Math.min(column, c)
        row = Math.min(row, r)
      }
  return column === sheets.columns ? { x: 0, y: 0 } : { x: column * paper.w, y: row * paper.h }
}
