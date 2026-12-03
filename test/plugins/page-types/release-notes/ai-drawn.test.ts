// リリースノートを AI に見せる形（aiDrawnOfDays）: 目次は新しい 31 日・新しい 6 か月の月・それより前の在る事。item は月・日付・行の id
import { expect, test } from "bun:test"
import { aiDrawnOfDays } from "../../../../web/src/plugins/page-types/release-notes/ai-drawn"
import { NO_GROUP, type ReleaseNoteDay } from "../../../../web/src/plugins/page-types/release-notes/lines"

// 日付 date の、行が count 本ある日
const day = (date: string, count = 1): ReleaseNoteDay => ({
  date,
  loose: Array.from({ length: count }, (_, i) => ({
    id: `${date}-${i}:line`,
    record: { subject: "@matomezu/taskboard:ticket", id: `${date}-${i}` },
    at: `${date}T10:00:00`,
    label: `${date}-${i}`,
    group: NO_GROUP,
    text: "t",
  })),
  groups: [],
})

// 2026-12-31 から 1 日ずつさかのぼった n 日（新しい順）
const daysBack = (n: number): ReleaseNoteDay[] =>
  Array.from({ length: n }, (_, i) => day(new Date(Date.UTC(2026, 11, 31 - i)).toISOString().slice(0, 10)))

test("目次の日は新しい 31 日、月は新しい月から 6 か月で、それより前は月の数と行の数と範囲だけ", () => {
  const outline = aiDrawnOfDays(daysBack(400)).outline as {
    days: { date: string }[]
    months: { month: string; count: number }[]
    older: unknown
  }
  expect(outline.days).toHaveLength(31)
  expect(outline.days[0]?.date).toBe("2026-12-31")
  expect(outline.days[30]?.date).toBe("2026-12-01")
  expect(outline.months.map(m => m.month)).toEqual(["2026-12", "2026-11", "2026-10", "2026-09", "2026-08", "2026-07"])
  expect(outline.months[0]?.count).toBe(31)
  expect(outline.older).toEqual({ months: 8, count: 216, from: "2025-11", to: "2026-06" })
})

test("6 か月は行の無い月も数え、それより前が無ければ older を付けない", () => {
  const outline = aiDrawnOfDays([day("2026-12-01", 2), day("2026-08-01"), day("2026-06-30")]).outline
  expect(outline).toEqual({
    days: [
      { date: "2026-12-01", count: 2 },
      { date: "2026-08-01", count: 1 },
      { date: "2026-06-30", count: 1 },
    ],
    months: [
      { month: "2026-12", count: 2 },
      { month: "2026-08", count: 1 },
    ],
    older: { months: 1, count: 1, from: "2026-06", to: "2026-06" },
  })
  expect(aiDrawnOfDays([day("2026-12-01")]).outline).not.toHaveProperty("older")
})

test("月は年をまたいで数える", () => {
  const outline = aiDrawnOfDays([day("2027-01-02"), day("2026-12-31"), day("2026-08-01"), day("2026-07-31")])
    .outline as { months: { month: string }[]; older: { from: string } }
  expect(outline.months.map(m => m.month)).toEqual(["2027-01", "2026-12", "2026-08"])
  expect(outline.older.from).toBe("2026-07")
})

test("item は、月でその月の日の目次、日付でその日、行の id でその行", () => {
  const { items } = aiDrawnOfDays([day("2026-12-02"), day("2026-11-30", 2), day("2025-01-05")])
  expect(items.get("2026-11")).toEqual([{ date: "2026-11-30", count: 2 }])
  expect(items.get("2025-01")).toEqual([{ date: "2025-01-05", count: 1 }])
  expect(items.get("2026-12-02")).toMatchObject({ date: "2026-12-02", lines: [{ id: "2026-12-02-0:line" }] })
  expect(items.get("2026-11-30-1:line")).toMatchObject({ date: "2026-11-30", id: "2026-11-30-1:line", text: "t" })
})
