// ツリーのページの印刷: 木を並べ（layout.ts。ビューと同じ並べ方と座標）、可変ページなら節が入るだけ並べた印刷区画の数と、節が載る印刷区画を返す（プレゼンテーションの printSheets）。
// 線は節から決まるので数えない。印刷では、印刷区画の境目をまたぐ節とそれより先を次の印刷区画へ送る（改ページ。printLaid）
import type { CoreCatalog, ItemPage, Point } from "../../../plugin-api"
import {
  breakShift,
  type GrowSides,
  NO_GROW,
  type PrintSheets,
  paperSize,
  printSheetsOf,
  type SettingReader,
  type SheetPurpose,
} from "../../base"
import { laidExtent, laidPage, MARGIN, type TreeLayout } from "./layout"

// 印刷のときの並べ方: 可変ページなら、印刷区画の境目をまたぐ節と、それより先（右・下）の節と線を、次の印刷区画の頭（余白 MARGIN の内側）まで
// 送る（改ページ。横と縦のそれぞれで。ビューの並びは変えない）
export function printLaid(
  catalog: CoreCatalog,
  page: ItemPage,
  on: { setting: SettingReader; grow: GrowSides | typeof NO_GROW },
): TreeLayout | null {
  const laid = laidPage(catalog, page, on)
  const paper = paperSize(catalog, page)
  if (!laid || on.grow === NO_GROW) return laid
  const dx = breakShift(
    laid.nodes.map(n => ({ at: n.x, size: n.w })),
    paper.w,
    MARGIN,
  )
  const dy = breakShift(
    laid.nodes.map(n => ({ at: n.y, size: n.h })),
    paper.h,
    MARGIN,
  )
  // 線の端は、つないでいる節と同じだけ送る（端の点の位置で決めると、ほかの節の改ページの分だけ節から離れることがある）
  const shifts = new Map(laid.nodes.map(n => [n.id, { x: dx(n.x), y: dy(n.y) }]))
  const moved = (p: Point, node: string): Point => {
    const d = shifts.get(node) ?? { x: 0, y: 0 }
    return { x: p.x + d.x, y: p.y + d.y }
  }
  return {
    ...laid,
    nodes: laid.nodes.map(n => ({ ...n, x: n.x + dx(n.x), y: n.y + dy(n.y) })),
    lines: laid.lines.map(l => ({ ...l, from: moved(l.from, l.parent), to: moved(l.to, l.child) })),
  }
}

export function treePrintSheets(
  catalog: CoreCatalog,
  page: ItemPage,
  on: { setting: SettingReader; grow: GrowSides | typeof NO_GROW; purpose: SheetPurpose },
): PrintSheets {
  const laid = on.purpose === "print" ? printLaid(catalog, page, on) : laidPage(catalog, page, on)
  const paper = paperSize(catalog, page)
  if (!laid) return { columns: 1, rows: 1, filled: new Set() }
  return printSheetsOf(paper, laid.nodes, on.grow, laidExtent(laid.nodes))
}
