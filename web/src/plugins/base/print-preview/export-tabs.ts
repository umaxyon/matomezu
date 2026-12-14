// HTML の書き出しのページタブ: 並べるエントリ 1 つが 1 つ（バインダは中のページをまとめて 1 つ）。写した紙を、並びの順にタブへ分ける
import { matomezuError, problem } from "../../../core/errors"
import type { PreviewedEntry } from "./previewed"

// ページタブ 1 つ: 名前と、そのタブのページの id
export interface ExportTab {
  title: string
  pages: readonly string[]
}

// 写した紙 1 枚: どのページの紙か（ページが無い紙は空）と、その HTML
export interface ExportSheet {
  page: string
  html: string
}

// 並べるエントリ（参照は指す先に替えた物）の、ページタブ
export function exportTabsOf(printed: Pick<PreviewedEntry, "lineup">): readonly ExportTab[] {
  return printed.lineup.flatMap((e): ExportTab[] => {
    if (e.kind === "binder") return [{ title: e.title, pages: e.lineup.map(p => p.id) }]
    if (e.kind === "page") return [{ title: e.title, pages: [e.id] }]
    return []
  })
}

// 刷る順の紙 sheets を、タブ tabs に分ける（紙は並びの順なので、今のタブに無いページの紙が来たら、そのページを持つ次のタブへ進む。
// 同じページが並びに 2 度あっても、紙は 1 度ずつ入る。ページが無い紙と、どのタブにも無いページの紙は今のタブに入れる）。紙の無いタブは出さない。
// 分けた紙の数が sheets の数と違えば投げる（紙を落とさない）
export function sheetsByTab(
  tabs: readonly ExportTab[],
  sheets: readonly ExportSheet[],
): readonly { title: string; sheets: readonly string[] }[] {
  const split = tabs.map(tab => ({ title: tab.title, sheets: [] as string[] }))
  let at = 0
  for (const sheet of sheets) {
    const next = tabs.findIndex((tab, i) => i >= at && tab.pages.includes(sheet.page))
    if (next >= 0) at = next
    split[at]?.sheets.push(sheet.html)
  }
  const kept = split.filter(tab => tab.sheets.length > 0)
  const count = kept.reduce((n, tab) => n + tab.sheets.length, 0)
  if (count !== sheets.length) throw matomezuError(problem("E170", { put: `${count}`, printed: `${sheets.length}` }))
  return kept
}
