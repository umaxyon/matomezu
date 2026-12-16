// チケットのワンタッチ操作: 管理者経由の伝言（閉じるは完了のレーンに無い物だけ）・担当にする・担当から外す（最後の 1 人を作業中のレーンで外すときはレーンを選ぶ）・レーンを移す

import { expect, test } from "bun:test"
import { ticketQuickActions } from "../../../web/src/plugins/taskboard/ticket/quick-actions"
import { fullProject, fullTicket } from "../../taskboard-fixtures"

const project = fullProject({
  doneLane: "done",
  workingLane: "doing",
  lanes: [
    { kind: "lane", id: "todo", name: "To do", prompt: "", cardSize: "inherit" },
    { kind: "lane", id: "doing", name: "Doing", prompt: "", cardSize: "inherit" },
    { kind: "lane", id: "done", name: "Done", prompt: "", cardSize: "inherit" },
    { kind: "unsorted", shown: true },
  ],
})
const read = { record: (subject: string) => (subject.endsWith("project") ? project : "none") }
const ticket = (lane: string, assignees: string[]) => fullTicket({ lane, assignees })
const keyOf = (k: string) => k.split(":").pop()
const UPDATE = "@matomezu/taskboard:ticket-update"

test("担当がいなければ振る伝言、いれば外す伝言。どちらにもレーンを移す伝言と閉じる伝言", () => {
  expect(ticketQuickActions(ticket("todo", []), read).admin.map(b => keyOf(b.label))).toEqual([
    "Please assign this ticket",
    "Please move this ticket to another lane",
    "Please close this ticket",
  ])
  expect(ticketQuickActions(ticket("todo", ["a"]), read).admin.map(b => keyOf(b.label))).toEqual([
    "Please take the assignees off this ticket",
    "Please move this ticket to another lane",
    "Please close this ticket",
  ])
})

test("完了のレーンのチケットには閉じる伝言を出さない", () => {
  expect(ticketQuickActions(ticket("done", []), read).admin.map(b => keyOf(b.label))).toEqual([
    "Please assign this ticket",
    "Please move this ticket to another lane",
  ])
})

test("レーンを移すは、今のレーンと完了のレーンを除いて選ぶ（未分類は最後）", () => {
  const [move] = ticketQuickActions(ticket("todo", []), read).record
  expect(move && "choose" in move && move.choose.options.map(o => o.args)).toEqual([
    { lane: "doing" },
    { lane: "unsorted" },
  ])
})

test("担当でなければ担当にする（完了のレーンでは理由を添えて押せない）、担当なら外す", () => {
  const actions = ticketQuickActions(ticket("todo", ["a"]), read)
  expect(actions.workroom("b")).toEqual([
    expect.objectContaining({ action: UPDATE, args: { assigneesAdd: ["b"] } }),
  ] as never)
  expect(actions.workroom("a")).toEqual([
    expect.objectContaining({ action: UPDATE, args: { assigneesRemove: ["a"] } }),
  ] as never)
  expect(ticketQuickActions(ticket("done", []), read).workroom("b")[0]?.refused).toBeDefined()
})

test("作業中のレーンで最後の 1 人を外すときは、作業中でも完了でもないレーンか、このままかを選ぶ。2 人いればそのまま外す", () => {
  const [last] = ticketQuickActions(ticket("doing", ["a"]), read).workroom("a")
  expect(last && "choose" in last && last.choose.options.map(o => o.args)).toEqual([
    { lane: "todo", assigneesRemove: ["a"] },
    { lane: "unsorted", assigneesRemove: ["a"] },
    { assigneesRemove: ["a"] },
  ])
  expect(ticketQuickActions(ticket("doing", ["a", "b"]), read).workroom("a")).toEqual([
    expect.objectContaining({ args: { assigneesRemove: ["a"] } }),
  ] as never)
})
