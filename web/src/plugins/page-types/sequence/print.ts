// シーケンス図の印刷: 並べ方は画面と同じ（layout.ts）。可変ページでは、印刷区画の境目をまたぐ行とそれより先を次の印刷区画へ送り（改ページ）、
// 2 つ目からの印刷区画の頭にも名前の箱を描く（設定の項目 repeat-names）。囲みと縦の線は、送ったあとの行に合わせて引く
import type { CoreCatalog, ItemPage, Rect } from "../../../plugin-api"
import {
  type GrowSides,
  NO_GROW,
  type PrintSheets,
  paperSize,
  printSheetsOf,
  type SettingReader,
  type SheetPurpose,
} from "../../base"
import { laidPage, type SequenceLayout } from "./layout"
import { REPEAT_NAMES } from "./settings"

export const printLaid = (
  catalog: CoreCatalog,
  page: ItemPage,
  on: { setting: SettingReader; grow: GrowSides | typeof NO_GROW },
): SequenceLayout | null =>
  laidPage(catalog, page, {
    ...on,
    ...(on.grow === NO_GROW ? {} : { breaks: { repeat: on.setting(REPEAT_NAMES) } }),
  })

// 描いた物の四角（名前の箱・縦の線・矢印とその字・補足・囲み）
const drawnRects = (laid: SequenceLayout): Rect[] => [
  ...laid.heads,
  ...laid.heads.map(h => ({ x: h.cx, y: h.y + h.h, w: 1, h: laid.bottom - h.y - h.h })),
  ...laid.arrows.map(a => {
    const x = Math.min(a.x1, a.x2, a.text.x)
    return { x, y: a.text.y, w: Math.max(a.x1, a.x2, a.text.x + a.text.w) - x, h: Math.max(a.y - a.text.y, a.text.h) }
  }),
  ...laid.remarks,
  ...laid.blocks,
]

export function sequencePrintSheets(
  catalog: CoreCatalog,
  page: ItemPage,
  on: { setting: SettingReader; grow: GrowSides | typeof NO_GROW; purpose: SheetPurpose },
): PrintSheets {
  const laid = on.purpose === "print" ? printLaid(catalog, page, on) : laidPage(catalog, page, on)
  if (!laid) return { columns: 1, rows: 1, filled: new Set() }
  return printSheetsOf(paperSize(catalog, page), drawnRects(laid), on.grow, laid.extent)
}
