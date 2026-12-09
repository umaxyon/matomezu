// スライドのページの印刷区画: 紙は 1 枚で（増えない）、描画シェイプが 1 つでも紙に掛かれば、その 1 枚を載っているとする（プレゼンテーションの printSheets。設定 slide-print が always なら何も無くても載り、never なら載らない）。
// 紙の外にはみ出た所は切れて刷る（ミニマップは base の置いたアイテムの絵）
import { type CoreCatalog, type ItemPage, type Rect, slideOf } from "../../../plugin-api"
import {
  NO_EXTENT,
  NO_GROW,
  NO_SIZE,
  type PrintSheets,
  paperSize,
  printSheetsOf,
  type SettingReader,
  slideScaleOf,
} from "../../base"
import { SLIDE_PRINT } from "./print-setting"

export function slidePrintSheets(catalog: CoreCatalog, page: ItemPage, on: { setting: SettingReader }): PrintSheets {
  const paper = paperSize(catalog, page)
  const mode = on.setting(SLIDE_PRINT)
  if (mode === "never") return { columns: 1, rows: 1, filled: new Set() }
  if (mode === "always") return printSheetsOf(paper, [{ x: 0, y: 0, w: paper.w, h: paper.h }], NO_GROW, NO_EXTENT)
  const rects: Rect[] = slideOf(page).flatMap(s => {
    const sized = slideScaleOf(catalog, s)
    return sized === NO_SIZE ? [] : [{ x: s.x, y: s.y, ...sized.outer }]
  })
  return printSheetsOf(paper, rects, NO_GROW, NO_EXTENT)
}
