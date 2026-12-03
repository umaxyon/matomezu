// リリースノートの行の並び（daysOf）: 日付の新しい順。日の中は、まとまりの無い行が先、まとまりはその順番で、まとまりの中は時点の新しい順
import { expect, test } from "bun:test"
import { daysOf, NO_GROUP, type ReleaseNoteLine } from "../../../../web/src/plugins/page-types/release-notes/lines"

const line = (id: string, at: string, group: ReleaseNoteLine["group"] = NO_GROUP): ReleaseNoteLine => ({
  id: `${id}:line`,
  record: { subject: "@matomezu/taskboard:ticket", id },
  at,
  label: id,
  group,
  text: `text ${id}`,
})
const s1 = { id: "s1", name: "ストーリー 1", order: 1 }
const s2 = { id: "s2", name: "ストーリー 2", order: 2 }

test("日付の新しい順に、日の中はまとまりの無い行を先に、まとまりは順番で並べる", () => {
  const days = daysOf(
    [
      line("a", "2026-12-01T10:00:00Z", s2),
      line("b", "2026-12-02T09:00:00Z"),
      line("c", "2026-12-01T11:00:00Z"),
      line("d", "2026-12-01T12:00:00Z", s1),
      line("e", "2026-12-01T13:00:00Z", s2),
    ],
    at => at.slice(0, 10),
  )
  expect(days.map(d => d.date)).toEqual(["2026-12-02", "2026-12-01"])
  expect(days[0]?.loose.map(l => l.label)).toEqual(["b"])
  expect(days[1]?.loose.map(l => l.label)).toEqual(["c"])
  expect(days[1]?.groups.map(g => [g.group.id, g.lines.map(l => l.label)])).toEqual([
    ["s1", ["d"]],
    ["s2", ["e", "a"]],
  ])
})

test("行が無ければ、日も無い", () => {
  expect(daysOf([], at => at)).toEqual([])
})
