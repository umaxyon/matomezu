// リリースノートのページを AI に見せる形（ページの JSON の drawn。base の aiDrawn）: ビューと同じ日ごとの行を、短い形で。目次は日付と行の数で、item は日付でその日、行の id でその行。
// 行の id は持ち主が決めた行の id（行のアンカーと同じ）。時刻はホストの時刻
import type { AiDrawnDef } from "../../base"
import { localTimeOf, notesReadsOf, type ReleaseNoteLine, releaseNoteDaysOf } from "./lines"

const lineForAi = (line: ReleaseNoteLine) => ({
  id: line.id,
  time: localTimeOf(line.at),
  label: line.label,
  text: line.text,
})

export const RELEASE_NOTES_AI_DRAWN: AiDrawnDef = {
  aiDescription:
    "The lines, by day (the host's date, newest first): [{date, lines, groups: [{name, lines}]}], a line being {id, time, label, text}. " +
    "With outline, [{date, count}]; with item, a date gives that day and a line's id gives that line.",
  readsOf: notesReadsOf,
  drawnOf: (catalog, entry, read) => {
    const days = releaseNoteDaysOf(catalog, entry, read).map(d => ({
      date: d.date,
      lines: d.loose.map(lineForAi),
      groups: d.groups.map(g => ({ name: g.group.name, lines: g.lines.map(lineForAi) })),
    }))
    const outline = days.map(d => ({
      date: d.date,
      count: d.lines.length + d.groups.reduce((n, g) => n + g.lines.length, 0),
    }))
    const items = new Map<string, unknown>()
    for (const d of days) {
      items.set(d.date, d)
      for (const l of d.lines) items.set(l.id, { date: d.date, ...l })
      for (const g of d.groups) for (const l of g.lines) items.set(l.id, { date: d.date, group: g.name, ...l })
    }
    return { all: days, outline, items }
  },
}
