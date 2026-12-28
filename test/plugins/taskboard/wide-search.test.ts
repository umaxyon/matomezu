// 横断検索のチケットの絞り（taskboard/wide-search/filter.ts）: 横断検索の当たりのチケットの id の集合と、プロジェクト・タグ・優先度の選びの掛け合わせ

import { expect, test } from "bun:test"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import type { WholeTicket } from "../../../web/src/plugins/taskboard/ticket"
import { ticketLabelParts } from "../../../web/src/plugins/taskboard/ticket/label"
import {
  boardsToShow,
  filterTickets,
  isFiltering,
  isInitialChoice,
  NO_FILTER,
  NO_STORY_FILTER,
  NO_TAGS,
  numberedTicketIds,
  searchTerms,
  ticketHits,
  ticketIdsOf,
  toggled,
} from "../../../web/src/plugins/taskboard/wide-search/filter"

const TICKET = "@matomezu/taskboard:ticket"
const HISTORY = "@matomezu/taskboard:ticket-history"
const ticket = (id: string, over: Partial<WholeTicket> = {}): WholeTicket => ({
  id,
  project: "p1",
  number: 1,
  name: id,
  body: "",
  lane: "todo",
  tags: [],
  priority: "medium",
  volume: "none",
  assignees: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  createdBy: { kind: "user" },
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
})
const all = [
  ticket("a"),
  ticket("b", { tags: ["bug"], priority: "high" }),
  ticket("c", { project: "p2", tags: ["bug"], volume: "m" }),
  ticket("d", { project: "p2", priority: "high", volume: "xl" }),
]
const projects = [
  { id: "p1", tags: [{ id: "bug" }] },
  { id: "p2", tags: [{ id: "bug" }] },
]
const ids = (f: Parameters<typeof filterTickets>[1]) => filterTickets(all, f, [], projects).map(t => t.id)

test("当たりは、チケットの当たりは自分の id、履歴の当たりは親のチケットの id になり、重ならない", () => {
  const hit = (kind: string, id: string, of?: { kind: string; id: string }) => ({
    kind,
    id,
    part: "body",
    brief: "",
    snippet: "",
    ...(of ? { of } : {}),
  })
  expect(
    ticketIdsOf(
      [
        hit(TICKET, "a"),
        hit(HISTORY, "h1", { kind: TICKET, id: "b" }),
        hit(HISTORY, "h2", { kind: TICKET, id: "a" }),
        hit(HISTORY, "h3"),
      ],
      TICKET,
    ),
  ).toEqual(["a", "b"])
})

test("絞りが無いか効いていなければ全部、言葉の当たりとプロジェクト・タグ・優先度・チケットボリュームの選びは掛け合わせて残す", () => {
  expect(ids(NO_STATE)).toEqual(["a", "b", "c", "d"])
  expect(isFiltering(NO_FILTER)).toBe(false)
  expect(ids(NO_FILTER)).toEqual(["a", "b", "c", "d"])
  expect(ids({ ...NO_FILTER, term: "x", hits: ["a", "c"] })).toEqual(["a", "c"])
  expect(ids({ ...NO_FILTER, hits: [] })).toEqual([])
  expect(ids({ ...NO_FILTER, projects: ["p2"] })).toEqual(["c", "d"])
  expect(ids({ ...NO_FILTER, tags: ["bug"] })).toEqual(["b", "c"])
  expect(ids({ ...NO_FILTER, tags: [NO_TAGS] })).toEqual(["a", "d"])
  expect(ids({ ...NO_FILTER, tags: [NO_TAGS, "bug"] })).toEqual(["a", "b", "c", "d"])
  expect(
    filterTickets([ticket("e", { tags: ["x", "bug"] })], { ...NO_FILTER, tags: ["bug"] }, [], projects),
  ).toHaveLength(1)
  expect(ids({ ...NO_FILTER, priorities: ["high"] })).toEqual(["b", "d"])
  expect(ids({ ...NO_FILTER, projects: ["p2"], tags: ["bug"], priorities: ["medium"], hits: ["c", "d"] })).toEqual([
    "c",
  ])
  expect(ids({ ...NO_FILTER, projects: ["p1", "p2"], priorities: ["high", "medium"] })).toEqual(["a", "b", "c", "d"])
  expect(isFiltering({ ...NO_FILTER, volumes: ["none"] })).toBe(true)
  expect(ids({ ...NO_FILTER, volumes: ["none"] })).toEqual(["a", "b"])
  expect(ids({ ...NO_FILTER, volumes: ["m", "xl"], priorities: ["high"] })).toEqual(["d"])
})

test("タグなしは、付けたタグが全部消えたチケットにも当たる。消えたタグと今在るタグが付いていれば、今在るタグで読む", () => {
  const tickets = [
    ticket("gone", { tags: ["x"] }),
    ticket("mixed", { tags: ["x", "bug"] }),
    ticket("noProject", { project: "p9", tags: ["bug"] }),
  ]
  const of = (chosen: string[]) => filterTickets(tickets, { ...NO_FILTER, tags: chosen }, [], projects).map(t => t.id)
  expect(of([NO_TAGS])).toEqual(["gone", "noProject"])
  expect(of(["bug"])).toEqual(["mixed"])
})

test("ストーリーの選びは、そのストーリーのチケットに当たる。ストーリー無しは、ストーリーの無いチケットと、無いストーリー・ほかのプロジェクトのストーリーを指すチケットに当たる", () => {
  const story = (id: string, project: string) => ({
    id,
    project,
    number: 1,
    name: id,
    body: "",
    prompt: "",
    closed: false,
    pos: { x: 0, y: 0 },
    links: [],
    createdAt: "",
    createdBy: { kind: "user" as const },
    updatedAt: "",
  })
  const stories = [story("s1", "p1"), story("s2", "p2")]
  const tickets = [
    ticket("a", { story: "s1" }),
    ticket("b"),
    ticket("c", { story: "gone" }),
    ticket("d", { story: "s2" }), // p1 のチケットが p2 のストーリーを指している
  ]
  const of = (chosen: string[]) =>
    filterTickets(tickets, { ...NO_FILTER, stories: chosen }, stories, projects).map(t => t.id)
  expect(isFiltering({ ...NO_FILTER, stories: ["s1"] })).toBe(true)
  expect(of(["s1"])).toEqual(["a"])
  expect(of([NO_STORY_FILTER])).toEqual(["b", "c", "d"])
  expect(of([NO_STORY_FILTER, "s1"])).toEqual(["a", "b", "c", "d"])
  expect(isInitialChoice({ ...NO_FILTER, stories: ["s1"] }, [])).toBe(false)
})

test("選びは、押すと入り、もう一度押すと外れる", () => {
  expect(toggled([], "a")).toEqual(["a"])
  expect(toggled(["a", "b"], "a")).toEqual(["b"])
})

test("数字で終わる語（プレフィクスに数字が続く形も、数字だけも）は、頭と番号に分ける", () => {
  expect(ticketLabelParts("M-0050")).toEqual({ prefix: "M-", number: 50 })
  expect(ticketLabelParts("M-10000")).toEqual({ prefix: "M-", number: 10000 })
  expect(ticketLabelParts("0164")).toEqual({ prefix: "", number: 164 })
  expect(ticketLabelParts("2026")).toEqual({ prefix: "", number: 2026 })
  expect(ticketLabelParts("login")).toBeUndefined()
  expect(ticketLabelParts("M-0000")).toBeUndefined()
})

test("横断検索に送る語は、打った語そのもの（番号は字として足さない）", () => {
  expect(searchTerms("M-0050 login")).toEqual(["M-0050", "login"])
  expect(searchTerms("  ログイン  ")).toEqual(["ログイン"])
  expect(searchTerms("T-0012 T-0012")).toEqual(["T-0012"])
})

test("番号の見せ方の語は、番号がぴったり同じで、頭があればプレフィクスも合うチケットに当たる", () => {
  const list = [
    ticket("m23", { number: 23 }),
    ticket("m230", { number: 230 }),
    ticket("m1023", { number: 1023 }),
    ticket("t23", { project: "p2", number: 23 }),
  ]
  const projects = [
    { id: "p1", prefix: "M-" },
    { id: "p2", prefix: "T-" },
  ]
  expect(numberedTicketIds(["M-0023"], list, projects)).toEqual(["m23"])
  expect(numberedTicketIds(["m-23"], list, projects)).toEqual(["m23"])
  expect(numberedTicketIds(["0023"], list, projects)).toEqual(["m23", "t23"])
  expect(numberedTicketIds(["X-0023", "手順"], list, projects)).toEqual([])
  expect(numberedTicketIds(["T-0023", "M-0230"], list, projects)).toEqual(["m230", "t23"])
  expect(ticketHits(["x", "m23"], ["M-0023"], list, projects)).toEqual(["x", "m23"])
})

test("選びの初めの状態は、出しているプロジェクトだけを選び、ほかは選ばない形", () => {
  expect(isInitialChoice({ ...NO_FILTER, projects: ["p2", "p1"] }, ["p1", "p2"])).toBe(true)
  expect(isInitialChoice({ ...NO_FILTER, projects: ["p1"] }, ["p1", "p2"])).toBe(false)
  expect(isInitialChoice({ ...NO_FILTER, projects: ["p1", "p3"] }, ["p1", "p2"])).toBe(false)
  expect(isInitialChoice({ ...NO_FILTER, projects: ["p1"], tags: [NO_TAGS] }, ["p1"])).toBe(false)
  expect(isInitialChoice({ ...NO_FILTER, projects: ["p1"], priorities: ["high"] }, ["p1"])).toBe(false)
  expect(isInitialChoice({ ...NO_FILTER, projects: ["p1"], volumes: ["m"] }, ["p1"])).toBe(false)
})

test("足すボード: 選んだプロジェクトと合うチケットのプロジェクトのうち、開いていて出していない物を 1 つずつ", () => {
  const projects = [{ id: "a" }, { id: "b" }, { id: "c" }]
  expect(
    boardsToShow({ projects: ["a", "b"] }, [{ project: "c" }, { project: "c" }, { project: "x" }], projects, ["a"]),
  ).toEqual(["b", "c"])
  expect(boardsToShow({ projects: [] }, [], projects, [])).toEqual([])
})
