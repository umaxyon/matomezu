// ワークルームの枠の履歴: 行が関わるワークルーム（書いた AI と、行が名指すワークルーム）で絞り、問うたクエスチョンを混ぜて、新しい順に 30 件まで

import { expect, test } from "bun:test"
import { FRAME_LIMIT, workroomTimeline } from "../../../web/src/plugins/taskboard/current-ticket/frame-history"
import { type HistoryRecord, rowWorkrooms } from "../../../web/src/plugins/taskboard/ticket-history"
import type { SheetBubble } from "../../../web/src/plugins/taskboard/ticket-screen/sheets"

const ai = (id: string) => ({ kind: "ai" as const, workroom: { id, name: id, bird: "inko" } })
const row = (id: string, at: string, more: Partial<HistoryRecord> = {}): HistoryRecord => ({
  id,
  ticket: "t1",
  topic: "@matomezu/taskboard:topic-move",
  text: "",
  at,
  by: { kind: "user" },
  ...more,
})

test("行が関わるワークルームは、書いた AI と、行が名指すワークルーム（取りかかり・担当の付け外し・起票の担当・完了で外した担当）", () => {
  expect(rowWorkrooms(row("r", "t", { by: ai("m"), added: ["a"], removed: ["b"] }))).toEqual(["m", "a", "b"])
  expect(rowWorkrooms(row("r", "t", { workroom: "a", by: ai("a") }))).toEqual(["a"])
  expect(rowWorkrooms(row("r", "t", { assignees: ["a", "b"] }))).toEqual(["a", "b"])
  expect(rowWorkrooms(row("r", "t", { released: ["c"] }))).toEqual(["c"])
  expect(rowWorkrooms(row("r", "t"))).toEqual([])
})

test("枠には、そのワークルームが関わった行と問うたクエスチョンを、チケットをまたいで新しい順に並べる。無いチケットの物は出さない", () => {
  const lines = [
    row("give", "2026-12-05T00:05:00.000Z", { by: ai("main"), added: ["sub"] }), // 振った: どちらの枠にも
    row("done", "2026-12-05T05:30:00.000Z", { topic: "@matomezu/taskboard:topic-complete", released: ["sub"] }), // 利用者が閉じた
    row("other", "2026-12-05T01:00:00.000Z", { by: ai("x") }),
    row("gone", "2026-12-05T02:00:00.000Z", { ticket: "removed", by: ai("sub") }),
  ]
  const bubble = { sheet: { id: "s1", openedAt: "2026-12-05T02:10:00.000Z" }, title: "q", ticket: "t1" } as SheetBubble
  const has = (ticket: string) => ticket === "t1"
  expect(workroomTimeline("sub", lines, [bubble], has).map(e => e.id)).toEqual(["done", "s1", "give"])
  expect(workroomTimeline("main", lines, [], has).map(e => e.id)).toEqual(["give"])
})

test(`枠は新しい方から ${FRAME_LIMIT} 件まで（行とクエスチョンを合わせて数える）`, () => {
  const lines = Array.from({ length: 40 }, (_, i) =>
    row(`r${i}`, `2026-12-05T00:${String(i).padStart(2, "0")}:00.000Z`, { by: ai("a") }),
  )
  const got = workroomTimeline("a", lines, [], () => true)
  expect(got).toHaveLength(FRAME_LIMIT)
  expect(got[0]?.id).toBe("r39")
})
