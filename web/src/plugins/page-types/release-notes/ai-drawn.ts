// リリースノートのページを AI に見せる形（ページの JSON の drawn。base の aiDrawn）: ビューと同じ日ごとの行を、短い形で。
// 行の id はその行のレコードの id（タスクボードならチケット）。時刻はホストの時刻
import type { AiDrawnDef } from "../../base"
import { localTimeOf, notesReadsOf, type ReleaseNoteLine, releaseNoteDaysOf } from "./lines"

const lineForAi = (line: ReleaseNoteLine) => ({
  id: line.record.id,
  time: localTimeOf(line.at),
  label: line.label,
  text: line.text,
})

export const RELEASE_NOTES_AI_DRAWN: AiDrawnDef = {
  readsOf: notesReadsOf,
  drawnOf: (catalog, entry, read) => {
    const days = releaseNoteDaysOf(catalog, entry, read)
    const all = days.map(d => ({
      date: d.date,
      lines: d.loose.map(lineForAi),
      groups: d.groups.map(g => ({ name: g.group.name, lines: g.lines.map(lineForAi) })),
    }))
    const outline = days.map(d => {
      const ids = [...d.loose, ...d.groups.flatMap(g => g.lines)].map(l => l.record.id)
      return { date: d.date, count: ids.length, ids }
    })
    const items = new Map<string, unknown>()
    for (const d of days) {
      for (const l of d.loose) items.set(l.record.id, { date: d.date, ...lineForAi(l) })
      for (const g of d.groups)
        for (const l of g.lines) items.set(l.record.id, { date: d.date, group: g.group.name, ...lineForAi(l) })
    }
    return { all, outline, items }
  },
}
