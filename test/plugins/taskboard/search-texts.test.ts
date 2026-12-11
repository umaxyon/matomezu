// 言葉で探すための文字: チケットは番号と名前が題・本文が本文、履歴の行は文が本文

import { expect, test } from "bun:test"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket"
import { HISTORY } from "../../../web/src/plugins/taskboard/ticket-history"
import { CORE_CATALOG } from "../../support"
import { fullProject } from "../../taskboard-fixtures"

test("a ticket's title is its number and name, and its body is the body", () => {
  const ticket = TICKET.record.parse({
    id: "t1",
    project: "p1",
    number: 12,
    name: "ログイン画面",
    body: "パスワードの確認",
    lane: "todo",
    tags: [],
    priority: "medium",
    volume: "none",
    assignees: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    createdBy: { kind: "user" },
    updatedAt: "2026-01-01T00:00:00.000Z",
  })
  expect(TICKET.searchTexts?.(ticket)).toEqual({ title: "12 ログイン画面", body: "パスワードの確認" })
})

test("a history line has only its text as the body", () => {
  const line = HISTORY.record.parse({
    id: "h1",
    ticket: "t1",
    topic: "topic-status",
    text: "確認が済んだ",
    at: "2026-01-01T00:00:00.000Z",
    by: { kind: "user" },
  })
  expect(HISTORY.searchTexts?.(line)).toEqual({ body: "確認が済んだ" })
})

test("a ticket's brief for the AI starts with its number as the board shows it: the project's prefix and 4 digits (4 digits without a prefix when the project cannot be read)", () => {
  const ticket = TICKET.record.parse({
    id: "t1",
    project: "p1",
    number: 12,
    name: "n",
    body: "",
    lane: "todo",
    tags: [],
    priority: "medium",
    volume: "none",
    assignees: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    createdBy: { kind: "user" },
    updatedAt: "2026-01-01T00:00:00.000Z",
  })
  const withProject = (project: unknown) => ({ catalog: CORE_CATALOG, record: () => project })
  const lanes = [{ kind: "lane", id: "todo", name: "やる", prompt: "", cardSize: "inherit" }]
  expect(
    TICKET.aiBrief?.(
      ticket,
      withProject(fullProject({ prefix: "M-", lanes: [...lanes, { kind: "unsorted", shown: true }] })),
    ),
  ).toBe("M-0012 n [やる]")
  expect(
    TICKET.aiBrief?.(
      ticket,
      withProject(fullProject({ prefix: "T", lanes: [...lanes, { kind: "unsorted", shown: true }] })),
    ),
  ).toBe("T0012 n [やる]")
  expect(TICKET.aiBrief?.(ticket, withProject("none"))).toBe("0012 n [todo]")
})

test("a ticket's brief for the AI shows its lane's and tags' names: unsorted for no lane, the id for a lane named unsorted, the tags in the project's order without removed ones", () => {
  const ticket = TICKET.record.parse({
    id: "t1",
    project: "p1",
    number: 12,
    name: "n",
    body: "",
    lane: "l1",
    tags: ["g2", "gone", "g1"],
    priority: "medium",
    volume: "none",
    assignees: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    createdBy: { kind: "user" },
    updatedAt: "2026-01-01T00:00:00.000Z",
  })
  const withLanes = (lanes: unknown) => ({
    catalog: CORE_CATALOG,
    record: () =>
      fullProject({
        prefix: "M-",
        lanes,
        tags: [
          { id: "g1", name: "設計", color: "primary", enabled: true, prompt: "" },
          { id: "g2", name: "急ぎ", color: "primary", enabled: true, prompt: "" },
        ],
      }),
  })
  expect(
    TICKET.aiBrief?.(
      ticket,
      withLanes([
        { kind: "lane", id: "l1", name: "作業中", prompt: "", cardSize: "inherit" },
        { kind: "unsorted", shown: true },
      ]),
    ),
  ).toBe("M-0012 n [作業中, 設計, 急ぎ]")
  expect(TICKET.aiBrief?.(ticket, withLanes([{ kind: "unsorted", shown: true }]))).toBe(
    "M-0012 n [unsorted, 設計, 急ぎ]",
  )
  expect(
    TICKET.aiBrief?.(
      ticket,
      withLanes([
        { kind: "lane", id: "l1", name: "unsorted", prompt: "", cardSize: "inherit" },
        { kind: "unsorted", shown: true },
      ]),
    ),
  ).toBe("M-0012 n [l1, 設計, 急ぎ]")
})

test("チケットの作業のレコードの名前: 短く呼ぶ名前はプレフィクスを付けた番号（プロジェクトが読めなければプレフィクス無し）、名前はチケットの名前", () => {
  const ticket = TICKET.record.parse({
    id: "t1",
    project: "p1",
    number: 12,
    name: "ログイン画面",
    body: "パスワードの確認",
    lane: "todo",
    tags: [],
    priority: "medium",
    volume: "none",
    assignees: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    createdBy: { kind: "user" },
    updatedAt: "2026-01-01T00:00:00.000Z",
  })
  const read = (project: unknown) => ({ record: () => project, find: () => [] })
  expect(TICKET.workRecordName?.(ticket, read(fullProject({ prefix: "M-" })))).toEqual({
    label: "M-0012",
    name: "ログイン画面",
  })
  expect(TICKET.workRecordName?.(ticket, read("none"))).toEqual({ label: "0012", name: "ログイン画面" })
})
