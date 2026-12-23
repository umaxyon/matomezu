// 印刷区画に何かが載っているか（ステージで何も載っていない印刷区画を暗くし、印刷プレビューでは並べない。両方がこの判定を使う）。
// 形は、掛かっている印刷区画のどれにも載る（sheetsOfShape。またいだ形は、印刷プレビューと印刷では紙の境目で切れる）。
// 利用者が手で置く図のタイプは、またいだ形を印刷プレビューの前に直してもらう（crossingShapes。印刷区画より大きい形は直せないので、切れてよい）。
// つなぐもの（線など）は、手で決めた所を表す点（定義の printBelongingPoints。線では手で直した区間の折れ目）がある印刷区画に載る（両端は形の印刷区画に載るので数えない。
// 通り抜けるだけの印刷区画と、紙の左か上の外には載らない）。判定できるのは、アイテムの位置をデータに持つタイプ（置けるアイテムのあるタイプ）だけ。
// ほかのタイプは null（どの印刷区画も載っているとして扱う）。ページの slide の形は、本体のタイプでだけ数える（背景は数えない）
import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import { slideIsBackground } from "../../../core/def/page-type"
import type { Rect, Size } from "../../../core/geom"
import { byConnector, type ItemPage, type PlacedShape, shapesOf, slideOf } from "../../../core/placed"
import { settingsAt } from "../book-settings"
import { type GrowSides, grownArea, type NO_EXTENT, NO_GROW, paperSize, sheetAt } from "../place/grow"
import { allRectsOf, NO_SIZE, portAreasOf } from "../place/placed"
import { slideScaleOf } from "../place/slide-scale"
import { placeableIn } from "../toolbox/toolbox"
import type { PrintSheets } from "."

// 印刷区画の鍵（列,行）
export const sheetKey = (column: number, row: number): string => `${column},${row}`

// 長さ len の印刷区画を並べた向きで、始め at・長さ size の形が掛かる印刷区画の番号（端がちょうど境目なら、次の印刷区画には掛からない。
// 紙の始めより前で終わる形は、どの印刷区画にも掛からない）
function cellsAlong(at: number, size: number, len: number): number[] {
  if (at + size < 0 || (size > 0 && at + size <= 0)) return []
  const first = Math.max(0, Math.floor(at / len))
  const last = Math.max(first, Math.ceil((at + size) / len - 1e-9) - 1)
  return Array.from({ length: last - first + 1 }, (_, i) => first + i)
}

// 四角 r の形が載る印刷区画（紙の大きさ paper で区切ったうちの、掛かっている印刷区画の列と行）
export function sheetsOfShape(r: Rect, paper: Size): { column: number; row: number }[] {
  return cellsAlong(r.x, r.w, paper.w).flatMap(column => cellsAlong(r.y, r.h, paper.h).map(row => ({ column, row })))
}

// 親の外に出る縁の形も含めて、親ごとに印刷する区画を求める。
function printRects(catalog: CoreCatalog, page: ItemPage) {
  const rects = allRectsOf(catalog, page)
  const group = (item: PlacedShape): Rect[] => {
    const own = rects.get(item.id)
    const attached = (item.shapes ?? []).flatMap(c => group(c as PlacedShape))
    return own ? [own, ...attached] : attached
  }
  return new Map(shapesOf(page).map(s => [s.id, group(s)]))
}

// ページ page の直下の形のうち、印刷区画の境目をまたぐ形の id（crossing。動かせば 1 つの印刷区画に入る）と、
// 印刷区画より大きくて、どこへ動かしてもまたぐ形の id（oversized）
export function crossingShapes(
  catalog: CoreCatalog,
  page: ItemPage,
): { crossing: readonly string[]; oversized: readonly string[] } {
  const paper = paperSize(catalog, page)
  const crossing: string[] = []
  const oversized: string[] = []
  if (!paper) return { crossing, oversized }
  for (const [id, rects] of printRects(catalog, page)) {
    if (new Set(rects.flatMap(r => sheetsOfShape(r, paper).map(c => sheetKey(c.column, c.row)))).size < 2) continue
    const w = Math.max(...rects.map(r => r.x + r.w)) - Math.min(...rects.map(r => r.x))
    const h = Math.max(...rects.map(r => r.y + r.h)) - Math.min(...rects.map(r => r.y))
    if (w > paper.w || h > paper.h) oversized.push(id)
    else crossing.push(id)
  }
  return { crossing, oversized }
}

// 中身の四角 rects（紙の座標）を並べたページの印刷区画（プレゼンテーションの printSheets が返す形）: 可変ページ（増やす向き grow）なら、中身の外枠 extent（中身が無ければ NO_EXTENT）が
// 入るだけ印刷区画を並べた数、そうでなければ 1 つ。中身の四角が載る印刷区画（形と同じ決まり。sheetsOfShape）を、載っている印刷区画にする
export function printSheetsOf(
  paper: Size,
  rects: readonly Rect[],
  grow: GrowSides | typeof NO_GROW,
  extent: Rect | typeof NO_EXTENT,
): PrintSheets {
  const filled = new Set(rects.flatMap(r => sheetsOfShape(r, paper).map(c => sheetKey(c.column, c.row))))
  if (grow === NO_GROW) return { columns: 1, rows: 1, filled }
  const { columns, rows } = grownArea(paper, grow, extent, false)
  return { columns, rows, filled }
}

// ページ page を紙の大きさ paper で区切ったうち、column 列目・row 行目の印刷区画を描くときの形: ページの直下の形全部（shapes。つなぐものは
// 全部の形の位置で引く）と、そのうちこの印刷区画に掛かる形（here）
export function sheetShapes(
  catalog: CoreCatalog,
  page: ItemPage,
  paper: Size,
  column: number,
  row: number,
): { shapes: readonly PlacedShape[]; here: readonly PlacedShape[] } {
  const shapes = shapesOf(page)
  const groups = printRects(catalog, page)
  const on = (item: PlacedShape) =>
    groups.get(item.id)?.some(r => sheetsOfShape(r, paper).some(c => c.column === column && c.row === row))
  return { shapes, here: shapes.filter(on) }
}

// ページ page で、何かが載っている印刷区画の鍵（判定できないタイプなら null）
export function filledSheets(catalog: CoreCatalog, page: ItemPage): ReadonlySet<string> | null {
  const paper = paperSize(catalog, page)
  const type = pageType(catalog, page.type)
  if (placeableIn(type, "items").length === 0) return null
  const filled = new Set<string>()
  const rects = allRectsOf(catalog, page)
  for (const r of rects.values()) for (const c of sheetsOfShape(r, paper)) filled.add(sheetKey(c.column, c.row))
  // ページの slide の形は、ページの本体のタイプでだけ、掛かっている印刷区画に載る（背景は、中身の載った印刷区画に敷くだけ。背景だけの印刷区画は載らない）
  for (const s of slideIsBackground(type) ? [] : slideOf(page)) {
    const sized = slideScaleOf(catalog, s)
    if (sized !== NO_SIZE)
      for (const c of sheetsOfShape({ x: s.x, y: s.y, ...sized.outer }, paper)) filled.add(sheetKey(c.column, c.row))
  }
  const areas = portAreasOf(catalog, page, rects)
  const setting = settingsAt(catalog, page)
  for (const [def, list] of byConnector(catalog, page))
    for (const p of def.printBelongingPoints?.(list, areas, setting) ?? []) {
      if (p.x < 0 || p.y < 0) continue
      const at = sheetAt(p, paper)
      filled.add(sheetKey(at.column, at.row))
    }
  return filled
}
