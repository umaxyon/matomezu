// リリースノートのページを AI に見せる形（ページの JSON の drawn。base の aiDrawn）: ビューと同じ日ごとの行を、短い形で。
// 目次は、新しい日（RECENT_DAYS 日）と、いちばん新しい月から RECENT_MONTHS か月の月ごとの数。それより前の月は、在る事と数と範囲だけを伝える。
// item は月（YYYY-MM）でその月の日の目次、日付でその日、行の id でその行。行の id は持ち主が決めた行の id（行のアンカーと同じ）。時刻はホストの時刻
import type { AiDrawn, AiDrawnDef } from "../../base"
import { localTimeOf, notesReadsOf, type ReleaseNoteDay, type ReleaseNoteLine, releaseNoteDaysOf } from "./lines"

// 目次に日ごとに載せる、行のある日の数
const RECENT_DAYS = 31
// 目次に月ごとに載せる月の数（いちばん新しい月を含め、暦で数える）
const RECENT_MONTHS = 6

const lineForAi = (line: ReleaseNoteLine) => ({
  id: line.id,
  time: localTimeOf(line.at),
  label: line.label,
  text: line.text,
})

// 日付（YYYY-MM-DD）の月（YYYY-MM）
const monthOf = (date: string): string => date.slice(0, 7)

// 月（YYYY-MM）を、暦の月の通し番号に
const monthIndexOf = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1

// 日ごとの行 days（日付の新しい順）を AI に見せる形に
export function aiDrawnOfDays(days: readonly ReleaseNoteDay[]): AiDrawn {
  const all = days.map(d => ({
    date: d.date,
    lines: d.loose.map(lineForAi),
    groups: d.groups.map(g => ({ name: g.group.name, lines: g.lines.map(lineForAi) })),
  }))
  const counted = all.map(d => ({
    date: d.date,
    count: d.lines.length + d.groups.reduce((n, g) => n + g.lines.length, 0),
  }))
  const months: { month: string; count: number; days: { date: string; count: number }[] }[] = []
  for (const d of counted) {
    const month = monthOf(d.date)
    const last = months.at(-1)
    if (last?.month === month) {
      last.count += d.count
      last.days.push(d)
    } else months.push({ month, count: d.count, days: [d] })
  }
  const newest = months[0] ? monthIndexOf(months[0].month) : 0
  const recent = months.filter(m => newest - monthIndexOf(m.month) < RECENT_MONTHS)
  const older = months.slice(recent.length)
  const outline = {
    days: counted.slice(0, RECENT_DAYS),
    months: recent.map(m => ({ month: m.month, count: m.count })),
    ...(older.length > 0 && {
      older: {
        months: older.length,
        count: older.reduce((n, m) => n + m.count, 0),
        from: older.at(-1)?.month,
        to: older[0]?.month,
      },
    }),
  }
  const items = new Map<string, unknown>()
  for (const m of months) items.set(m.month, m.days)
  for (const d of all) {
    items.set(d.date, d)
    for (const l of d.lines) items.set(l.id, { date: d.date, ...l })
    for (const g of d.groups) for (const l of g.lines) items.set(l.id, { date: d.date, group: g.name, ...l })
  }
  return { all, outline, items }
}

export const RELEASE_NOTES_AI_DRAWN: AiDrawnDef = {
  aiDescription:
    "The lines, by day (the host's date, newest first): [{date, lines, groups: [{name, lines}]}], a line being {id, time, label, text}. " +
    `With outline, {days: [{date, count}], months: [{month, count}], older: {months, count, from, to}}: days, the newest ${RECENT_DAYS} days with lines; ` +
    `months, the newest ${RECENT_MONTHS} months counted from the newest month; older (only when there are months before them), how many months and lines come before and which months they span. ` +
    "With item, a month (YYYY-MM, any month) gives its days as [{date, count}], a date gives that day and a line's id gives that line.",
  readsOf: notesReadsOf,
  drawnOf: (catalog, entry, read) => aiDrawnOfDays(releaseNoteDaysOf(catalog, entry, read)),
}
