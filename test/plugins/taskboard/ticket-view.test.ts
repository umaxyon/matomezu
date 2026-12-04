// チケットスクリーンが見せる物の整え方: チケット履歴の行（新しい順）・行の起きた事の文・日ごとのまとめ・担当（ticket/assignees.ts）

import { expect, test } from "bun:test"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import { assigneesOf } from "../../../web/src/plugins/taskboard/ticket/assignees"
import { knowledgePatch, viewOf } from "../../../web/src/plugins/taskboard/ticket-screen"
import {
  dayHeading,
  groupByDay,
  historyRows,
  rowText,
  timeOf,
  topicColor,
  topicTail,
  whenOf,
} from "../../../web/src/plugins/taskboard/ticket-screen/view"

const ticket = {
  id: "t1",
  project: "p",
  number: 3,
  name: "n",
  body: "",
  lane: "unsorted",
  tag: "none",
  priority: "medium",
  assignees: ["gone", "b", "a"],
  createdAt: "2026-11-11T09:05:00.000Z",
  createdBy: { kind: "user" },
  updatedAt: "2026-11-11T09:05:00.000Z",
} as never
const line = (id: string, at: string, ticket = "t1") =>
  ({ id, ticket, topic: "x", text: id, at, by: { kind: "user" } }) as never

test("チケット履歴の行は、そのチケットの物を、新しい順に並べる（同じ時点は id の降順）", () => {
  const rows = historyRows(ticket, [
    line("b", "2026-11-12T01:00:00.000Z"),
    line("a", "2026-11-12T01:00:00.000Z"),
    line("c", "2026-11-11T10:00:00.000Z"),
    line("other", "2026-11-13T00:00:00.000Z", "t2"),
  ])
  expect(rows.map(r => r.id)).toEqual(["b", "a", "c"])
})

test("日ごとにまとめる。日の区切りは時間帯で変わる", () => {
  const rows = historyRows(ticket, [line("a", "2026-11-11T20:00:00.000Z")])
  expect(groupByDay(rows, "UTC").map(d => [d.day, d.items.length])).toEqual([["2026-11-11", 1]])
  // 東京では 20:00Z は翌日の朝 5 時
  expect(groupByDay(rows, "Asia/Tokyo").map(d => [d.day, d.items.length])).toEqual([["2026-11-12", 1]])
  expect(timeOf("2026-11-11T20:00:00.000Z", "Asia/Tokyo")).toBe("05:00")
  expect(whenOf("2026-11-11T20:00:00.000Z", "Asia/Tokyo")).toBe("2026/11/12 05:00")
  expect(dayHeading("2026-11-12", "ja")).toContain("11")
})

test("担当は、チケットの並びのまま、もう無いワークルームを外す", () => {
  const rooms = [{ id: "a" }, { id: "b" }]
  expect(assigneesOf(ticket, rooms).map(w => w.id)).toEqual(["b", "a"])
})

test("題の色は題の表から。表に無い題は色を付けず、id の終わりを名前にする", () => {
  expect(topicColor("@matomezu/taskboard:topic-create")).toBe("success")
  expect(topicColor("@matomezu/taskboard:topic-move")).toBe("primary")
  expect(topicColor("a:gone")).toBeUndefined()
  expect(topicTail("@x/y:topic-review")).toBe("topic-review")
})

test("チケットスクリーンの画面の状態は、開いているチケットが替われば初めの形に戻る", () => {
  const first = viewOf(NO_STATE, "t1")
  expect(first).toEqual({ ticket: "t1", mode: "rendered-only", side: "body", maximized: false })
  const changed = { ...first, maximized: true, sheet: "s" }
  expect(viewOf(changed, "t1")).toBe(changed)
  expect(viewOf(changed, "t2")).toEqual({ ticket: "t2", mode: "rendered-only", side: "body", maximized: false })
})

test("行の起きた事の文: 操作の中で書いた行は題と名指す物から組み、人の書いた文の行だけ番号をリンクにする", () => {
  const T = (k: string, v: Record<string, string> = {}) =>
    Object.entries(v).reduce((s, [n, x]) => s.replace(`{${n}}`, x), k)
  const look = {
    t: T,
    lang: "en",
    workroom: (id: string) => ({ a: "sub1", b: "sub2" })[id] ?? "?",
    lane: (id: string) => ({ l1: "Todo", l2: "Doing" })[id] ?? "Unsorted",
    topicName: "TOPIC",
  }
  const row = (topic: string, more: Record<string, unknown> = {}) =>
    ({
      id: "r",
      ticket: "t1",
      topic: `@matomezu/taskboard:${topic}`,
      text: "",
      at: "t",
      by: { kind: "user" },
      ...more,
    }) as never
  expect(rowText(row("topic-create"), look).text).toBe("Filed this ticket")
  expect(rowText(row("topic-create", { lane: "l1" }), look).text).toBe("Todo, no assignees")
  expect(rowText(row("topic-create", { lane: "l1", assignees: ["a", "b"] }), look).text).toBe(
    "Todo, assignees sub1 sub2",
  )
  expect(rowText(row("topic-start", { workroom: "a", lanes: { from: "l1", to: "l2" } }), look).text).toBe(
    "sub1 started, Todo → Doing",
  )
  expect(rowText(row("topic-leave", { workroom: "b", unassigned: true }), look).text).toBe(
    "sub2 left and was unassigned",
  )
  expect(rowText(row("topic-move", { added: ["b"], removed: ["a"] }), look).text).toBe("assigned sub2, unassigned sub1")
  expect(rowText(row("topic-complete", { released: ["a"] }), look).text).toBe("TOPIC: sub1")
  expect(rowText(row("topic-status", { text: "T-0001 を見た" }), look)).toEqual({ text: "T-0001 を見た", linked: true })
})

test("ナレッジのボタンを押すと、重ねて開いていたクエスチョンを引っ込める。右が替わるときは最大化も解き、何も替わらなければ変えない", () => {
  const view = { ticket: "t1", mode: "rendered-only", side: "body", maximized: true, sheet: "s1" } as const
  // 本文を出したままクエスチョンを開いていて、［本文］を押す: クエスチョンだけ引っ込め、最大化はそのまま
  expect(knowledgePatch(view, "body")).toEqual({ sheet: undefined })
  // ［作業ブック］を押す: 右を替え、クエスチョンを引っ込め、最大化を解く
  expect(knowledgePatch(view, "work-book")).toEqual({ side: "work-book", maximized: false, sheet: undefined })
  // クエスチョンを開いていなければ、今と同じボタンは何も変えない
  expect(knowledgePatch({ ...view, sheet: undefined }, "body")).toBeUndefined()
})
