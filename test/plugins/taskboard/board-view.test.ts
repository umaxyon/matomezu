// タスクボードの見せ方の決め事（taskboard/board の shown.ts・sort.ts・maximize.ts）・カレントチケットの判定（current-work の canBecomeCurrent・staysCurrent と、作業の様子の workroomActivity）・チケットの番号と担当（ticket/label.ts・assignees.ts）と、利用者の設定 2 つ（board/user-settings.ts）

import { expect, test } from "bun:test"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import { NO_RECORD } from "../../../web/src/core/records"
import { workroomActivityOf } from "../../../web/src/plugins/base/participant/activity"
import { autoInputOf } from "../../../web/src/plugins/base/settings/user-settings"
import { laneKeyOf, movedLanes } from "../../../web/src/plugins/taskboard/board/lane-order"
import {
  maximizedAmong,
  released,
  shownLaneMax,
  toggleBoard,
  toggleLane,
  withoutGoneLane,
} from "../../../web/src/plugins/taskboard/board/maximize"
import {
  cardSizeOf,
  hasCard,
  lanesOf,
  orderedProjects,
  shownProjects,
  ticketsByLane,
  ticketsOfProjects,
  withoutClosedChoices,
} from "../../../web/src/plugins/taskboard/board/shown"
import { DEFAULT_SORT, type SortRules, sortTickets } from "../../../web/src/plugins/taskboard/board/sort"
import { PROJECT_ORDER, SHOWN_PROJECTS } from "../../../web/src/plugins/taskboard/board/user-settings"
import { CURRENT_WORK } from "../../../web/src/plugins/taskboard/current-work"
import { canBecomeCurrent, staysCurrent } from "../../../web/src/plugins/taskboard/current-work/work"
import { PROJECT, type Project } from "../../../web/src/plugins/taskboard/project"
import { TICKET, type WholeTicket } from "../../../web/src/plugins/taskboard/ticket"
import { assigneesOf } from "../../../web/src/plugins/taskboard/ticket/assignees"
import { ticketLabel } from "../../../web/src/plugins/taskboard/ticket/label"
import { tagsOf } from "../../../web/src/plugins/taskboard/ticket/tags"
import { type HistoryRecord, newestFirst } from "../../../web/src/plugins/taskboard/ticket-history"
import { NO_FILTER } from "../../../web/src/plugins/taskboard/wide-search/filter"
import { CORE_CATALOG } from "../../support"

const project = (id: string, over: Partial<Project> = {}): Project => ({
  id,
  name: id,
  prefix: "T-",
  closed: false,
  lanes: [
    { kind: "lane", id: "todo", name: "未着手", prompt: "", cardSize: "inherit" },
    { kind: "unsorted", shown: false },
    { kind: "lane", id: "done", name: "完了", prompt: "", cardSize: "inherit" },
  ],
  tags: [
    { id: "task", name: "タスク", color: "primary", enabled: true, prompt: "" },
    { id: "bug", name: "バグ", color: "danger", enabled: true, prompt: "" },
  ],
  doneLane: "done",
  cardSize: "medium",
  cardShows: { priority: true, volume: true },
  laneShows: { count: true },
  storyPrefix: "S",
  ...over,
})
const ticket = (id: string, over: Partial<WholeTicket> = {}): WholeTicket => ({
  id,
  project: "p1",
  number: Number(id.replace(/\D/g, "")) || 1,
  name: id,
  body: "",
  lane: "todo",
  priority: "medium",
  volume: "none",
  assignees: [],
  createdAt: "2026-11-01T00:00:00.000Z",
  createdBy: { kind: "user" },
  updatedAt: "2026-11-01T00:00:00.000Z",
  tags: [],
  ...over,
})
const line = (id: string, ticketId: string, at: string): HistoryRecord => ({
  id,
  ticket: ticketId,
  topic: "@matomezu/taskboard:topic-status",
  text: id,
  at,
  by: { kind: "user" },
})

test("一覧は、利用者の並びにある物をその順に、並びに無い物は後ろに名前の順。閉じたプロジェクトと試験用プロジェクトは出さない", () => {
  const all = [project("b"), project("a"), project("c"), project("z", { closed: true }), project("y", { trial: true })]
  expect(orderedProjects(all, ["c", "z", "gone", "b"]).map(p => p.id)).toEqual(["c", "b", "a"])
  expect(orderedProjects(all, []).map(p => p.id)).toEqual(["a", "b", "c"])
})

test("出しているタスクボードは、設定の値が無ければ並びの最初の 1 枚、空の並びなら何も出さず、あれば並びの順で、並びに無い物は出さない", () => {
  const ordered = [project("c"), project("b"), project("a")]
  expect(shownProjects(ordered, undefined).map(p => p.id)).toEqual(["c"])
  expect(shownProjects(ordered, []).map(p => p.id)).toEqual([])
  expect(shownProjects(ordered, ["a", "c", "gone"]).map(p => p.id)).toEqual(["c", "a"])
})

test("タスクボードのレーンは設定の並びのとおりで、未分類は「未分類を表示する」がオンのときと、絞りに合うチケットが未分類にあるときに出る", () => {
  expect(lanesOf(project("p1")).map(l => l.id)).toEqual(["todo", "done"])
  const withUnsorted = project("p1", {
    lanes: [
      { kind: "lane", id: "todo", name: "未着手", prompt: "", cardSize: "inherit" },
      { kind: "unsorted", shown: true },
    ],
  })
  expect(lanesOf(withUnsorted)).toEqual([
    { id: "todo", name: "未着手" },
    { id: "unsorted", name: null },
  ])
  // 絞りの間（絞りに合うチケットをレーンごとに分けた物を渡す）: 未分類に合うチケットがあれば、隠していても並びの位置に出す
  const hidden = project("p1", {
    lanes: [
      { kind: "unsorted", shown: false },
      { kind: "lane", id: "todo", name: "未着手", prompt: "", cardSize: "inherit" },
    ],
  })
  expect(lanesOf(hidden, ticketsByLane([ticket("T1", { lane: "gone" })], hidden)).map(l => l.id)).toEqual([
    "unsorted",
    "todo",
  ])
  expect(lanesOf(hidden, ticketsByLane([ticket("T1")], hidden)).map(l => l.id)).toEqual(["todo"])
  expect(lanesOf(hidden, {}).map(l => l.id)).toEqual(["todo"])
})

test("チケットカードがボードに出るのは、レーンの並びにあるレーンのチケットと、未分類が出ているときの未分類（無いレーンを含む）のチケット", () => {
  const hidden = project("p1")
  expect(hasCard(hidden, { lane: "todo" })).toBe(true)
  expect(hasCard(hidden, { lane: "gone" })).toBe(false)
  const shown = project("p1", {
    lanes: [
      { kind: "lane", id: "todo", name: "未着手", prompt: "", cardSize: "inherit" },
      { kind: "unsorted", shown: true },
    ],
  })
  expect(hasCard(shown, { lane: "gone" })).toBe(true)
})

test("チケットはレーンごとに分け、無いレーンのチケットは未分類に入る。ほかのプロジェクトのチケットは入らない", () => {
  const p = project("p1")
  const by = ticketsByLane(
    [ticket("T1"), ticket("T2", { lane: "done" }), ticket("T3", { lane: "gone" }), ticket("T4", { project: "p2" })],
    p,
  )
  expect(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.map(t => t.id)]))).toEqual({
    todo: ["T1"],
    done: ["T2"],
    unsorted: ["T3"],
  })
})

test("タグは id で引き、無いタグは外して、プロジェクトのタグの順に並べる。担当は、あるワークルームだけを書いた順に", () => {
  const p = project("p1")
  expect(tagsOf(p, ticket("T1", { tags: ["bug", "gone", "task"] })).map(t => t.name)).toEqual(["タスク", "バグ"])
  expect(tagsOf(p, ticket("T1", { tags: [] }))).toEqual([])
  expect(
    assigneesOf(ticket("T1", { assignees: ["r2", "gone", "r1"] }), [{ id: "r1" }, { id: "r2" }]).map(w => w.id),
  ).toEqual(["r2", "r1"])
})

test("並べ方は、使う項目を上から比べる。既定は id の降順。タグは設定の並びの順で、付いたタグを 1 つ目から比べ（前が同じなら短い方が先）、タグなしと無いタグだけは最後。何も使わなければ元の並び", () => {
  const list = [
    ticket("T1", { priority: "low", volume: "xl", tags: ["bug"], updatedAt: "2026-11-03T00:00:00.000Z" }),
    ticket("T2", { priority: "high", volume: "none", tags: ["task"], updatedAt: "2026-11-01T00:00:00.000Z" }),
    ticket("T3", { priority: "high", volume: "s", tags: ["gone"], updatedAt: "2026-11-02T00:00:00.000Z" }),
    ticket("T4", { priority: "medium", volume: "m", tags: ["bug", "task"], updatedAt: "2026-11-01T00:00:00.000Z" }),
  ]
  const ids = (rules: SortRules) => sortTickets(list, rules, ["task", "bug"]).map(t => t.id)
  expect(ids(DEFAULT_SORT)).toEqual(["T4", "T3", "T2", "T1"])
  const on = (...keys: [string, boolean][]): SortRules =>
    DEFAULT_SORT.map(r => ({
      ...r,
      on: keys.some(([k]) => k === r.key),
      desc: keys.find(([k]) => k === r.key)?.[1] ?? false,
    }))
  expect(ids(on(["priority", true], ["updated", false]))).toEqual(["T2", "T3", "T4", "T1"])
  // チケットボリュームは段の順で、見積もっていない none がいちばん小さい
  expect(ids(on(["volume", false]))).toEqual(["T2", "T3", "T4", "T1"])
  expect(ids(on(["volume", true]))).toEqual(["T1", "T4", "T3", "T2"])
  // T4 はタスクとバグ（プロジェクトの順に 0・1）、T2 はタスク（0）だけ、T1 はバグ（1）
  expect(ids(on(["tag", false]))).toEqual(["T2", "T4", "T1", "T3"])
  expect(ids(on())).toEqual(["T1", "T2", "T3", "T4"])
})

test("番号の見せ方は、プレフィクスに 4 桁まで 0 で埋めた番号。10000 からはそのまま", () => {
  expect(ticketLabel("T-", 3)).toBe("T-0003")
  expect(ticketLabel("BUG-", 42)).toBe("BUG-0042")
  expect(ticketLabel("T-", 1000)).toBe("T-1000")
  expect(ticketLabel("T-", 10000)).toBe("T-10000")
})

test("タスクボードの最大化は 1 つだけ。レーンを最大化するとタスクボードも最大化し、元に戻すと前のタスクボードの最大化に戻る。出ていくタスクボードの最大化と、出なくなったレーンの最大化は解く", () => {
  expect(toggleBoard(NO_STATE, "a")).toEqual({ board: "a" })
  expect(toggleBoard({ board: "a" }, "a")).toBe(NO_STATE)
  expect(toggleBoard({ board: "a" }, "b")).toEqual({ board: "b" })
  expect(toggleBoard({ board: "a", lane: "x", boardWasMax: true }, "a")).toBe(NO_STATE)
  // タスクボードを最大化していて、そのレーンを最大化・戻す → タスクボードの最大化に戻る
  const lane = toggleLane({ board: "a" }, "a", "x")
  expect(lane).toEqual({ board: "a", lane: "x", boardWasMax: true })
  expect(toggleLane(lane, "a", "x")).toEqual({ board: "a" })
  // 何も最大化していなくて、レーンを最大化・戻す → 何も最大化しない
  const alone = toggleLane(NO_STATE, "a", "x")
  expect(alone).toEqual({ board: "a", lane: "x", boardWasMax: false })
  expect(toggleLane(alone, "a", "x")).toBe(NO_STATE)
  expect(toggleLane({ board: "a", lane: "x", boardWasMax: false }, "a", "y")).toMatchObject({ lane: "y" })
  expect(released({ board: "a" }, "a")).toBe(NO_STATE)
  expect(released({ board: "a" }, "b")).toEqual({ board: "a" })
  expect(maximizedAmong({ board: "a" }, ["a", "b"])).toEqual({ board: "a" })
  expect(maximizedAmong({ board: "a" }, ["b"])).toBe(NO_STATE)
  // 最大化しているレーンが出なくなったら、レーンの最大化だけを解く（タスクボードの最大化は残す）
  expect(withoutGoneLane({ board: "a", lane: "unsorted" }, "a", ["x"])).toEqual({ board: "a" })
  const kept = { board: "a", lane: "x" }
  expect(withoutGoneLane(kept, "a", ["x"])).toBe(kept)
  expect(withoutGoneLane(kept, "b", [])).toBe(kept)
  expect(withoutGoneLane(NO_STATE, "a", [])).toBe(NO_STATE)
  // ふつうのレーンが 0 本でも解ける
  expect(withoutGoneLane(kept, "a", [])).toEqual({ board: "a" })
  expect(shownLaneMax("x", ["x"])).toBe("x")
  expect(shownLaneMax("x", ["y"])).toBeUndefined()
  expect(shownLaneMax(undefined, ["x"])).toBeUndefined()
})

test("チケット履歴は新しい順", () => {
  expect(newestFirst([line("a", "T1", "x"), line("b", "T1", "x")]).map(h => h.id)).toEqual(["b", "a"])
})

test("カレントチケットになれるのは、担当に入っていて作業中のレーンにあるチケット（担当の 2 人目でも。閉じたプロジェクトでも）", () => {
  const working = project("p1", {
    workingLane: "doing",
    lanes: [
      { kind: "lane", id: "todo", name: "未着手", prompt: "", cardSize: "inherit" },
      { kind: "lane", id: "doing", name: "作業中", prompt: "", cardSize: "inherit" },
      { kind: "unsorted", shown: false },
    ],
  })
  const closed = project("p2", { ...working, id: "p2", closed: true })
  expect(canBecomeCurrent(ticket("T1", { lane: "doing", assignees: ["r2", "r1"] }), "r1", working)).toBe(true)
  expect(canBecomeCurrent(ticket("T1", { lane: "doing", assignees: ["r2"] }), "r1", working)).toBe(false)
  expect(canBecomeCurrent(ticket("T1", { lane: "todo", assignees: ["r1"] }), "r1", working)).toBe(false)
  expect(canBecomeCurrent(ticket("T1", { lane: "unsorted", assignees: ["r1"] }), "r1", working)).toBe(false)
  expect(canBecomeCurrent(ticket("T1", { lane: "doing", assignees: ["r1"] }), "r1", NO_RECORD)).toBe(false)
  expect(canBecomeCurrent(ticket("T1", { lane: "doing", assignees: ["r1"], project: "p2" }), "r1", closed)).toBe(true)
})

test("カレントチケットのままなのは、作業中のレーンから右へ完了のレーンの手前まで（完了が左か無ければ右の全部。未分類と無いレーンは違う）で、カレントワークが指していて担当に入っている間", () => {
  const row = (id: string) => ({ kind: "lane" as const, id, name: id, prompt: "", cardSize: "inherit" as const })
  const unsorted = { kind: "unsorted" as const, shown: true }
  const order = [row("todo"), row("doing"), unsorted, row("test"), row("done"), row("after")]
  const p = project("p1", { workingLane: "doing", doneLane: "done", lanes: order })
  const { doneLane: _done, ...noDone } = p
  const { workingLane: _working, ...noWorking } = p
  const doneLeft = project("p1", { ...p, lanes: [row("done"), row("todo"), row("doing"), unsorted, row("after")] })
  const lanesOf = (q: typeof p) =>
    ["todo", "doing", "unsorted", "test", "done", "after", "gone"].filter(lane =>
      staysCurrent({ id: "r1", ticket: "T1" }, ticket("T1", { lane, assignees: ["r1"] }), q),
    )
  expect(lanesOf(p)).toEqual(["doing", "test"])
  expect(lanesOf(noDone)).toEqual(["doing", "test", "done", "after"])
  expect(lanesOf(doneLeft)).toEqual(["doing", "after"])
  expect(lanesOf(noWorking)).toEqual([])
  const testing = ticket("T1", { lane: "test", assignees: ["r1"] })
  expect(staysCurrent({ id: "r1", ticket: "T2" }, testing, p)).toBe(false)
  expect(staysCurrent({ id: "r2", ticket: "T1" }, testing, p)).toBe(false)
  expect(staysCurrent({ id: "r1", ticket: "T1" }, testing, NO_RECORD)).toBe(false)
  expect(canBecomeCurrent(testing, "r1", p)).toBe(false)
})

test("1 つのレーンが完了と作業中を兼ねない（プロジェクトの形が断る）", () => {
  const p = project("p1", {
    workingLane: "done",
    lanes: [
      { kind: "lane", id: "done", name: "完了", prompt: "", cardSize: "inherit" },
      { kind: "unsorted", shown: false },
    ],
  })
  const { doneLane: _done, ...noDone } = p
  expect(PROJECT.record.safeParse(noDone).success).toBe(true)
  expect(PROJECT.record.safeParse(p).success).toBe(false)
})

test("利用者の設定 2 つは利用者だけが変え、値の形から入力Formが作れないので、全体設定の並びには出ない", () => {
  expect(PROJECT_ORDER.userOnly).toBe(true)
  expect(SHOWN_PROJECTS.userOnly).toBe(true)
  expect(PROJECT_ORDER.default).toEqual([])
  expect("default" in SHOWN_PROJECTS).toBe(false)
  expect(autoInputOf(CORE_CATALOG, PROJECT_ORDER)).toBeNull()
  expect(autoInputOf(CORE_CATALOG, SHOWN_PROJECTS)).toBeNull()
})

test("レーンのドラッグによる並べ替えは、未分類の行も含む並びで、ドラッグしたレーンを離したレーンの位置へ移す", () => {
  const lane = (id: string) => ({ kind: "lane" as const, id, name: id, prompt: "", cardSize: "inherit" as const })
  const rows: Project["lanes"] = [lane("a"), lane("b"), { kind: "unsorted" as const, shown: true }, lane("c")]
  const keys = (list: typeof rows) => list.map(laneKeyOf)
  expect(keys(movedLanes(rows, "c", "a"))).toEqual(["c", "a", "b", "unsorted"])
  expect(keys(movedLanes(rows, "a", "unsorted"))).toEqual(["b", "unsorted", "a", "c"])
  expect(keys(movedLanes(rows, "b", "b"))).toEqual(["a", "b", "unsorted", "c"])
  expect(keys(movedLanes(rows, "gone", "a"))).toEqual(["a", "b", "unsorted", "c"])
})

test("レーンのチケットカードの大きさは、レーンの cardSize。inherit・未分類・無いレーンなら、プロジェクトの cardSize", () => {
  const p = project("p", {
    cardSize: "large",
    lanes: [
      { kind: "lane", id: "todo", name: "未着手", prompt: "", cardSize: "inherit" },
      { kind: "unsorted", shown: true },
      { kind: "lane", id: "done", name: "完了", prompt: "", cardSize: "small" },
    ],
  })
  expect(cardSizeOf(p, "todo")).toBe("large")
  expect(cardSizeOf(p, "done")).toBe("small")
  expect(cardSizeOf(p, "unsorted")).toBe("large")
  expect(cardSizeOf(p, "gone")).toBe("large")
})

test("ワークルームの作業の様子は、カレントワークが指すチケットがカレントチケットなら作業中、無ければ空き。行の下の 1 行と同じ判定", () => {
  const p = project("p1", {
    workingLane: "doing",
    lanes: [
      { kind: "lane", id: "todo", name: "未着手", prompt: "", cardSize: "inherit" },
      { kind: "lane", id: "doing", name: "作業中", prompt: "", cardSize: "inherit" },
      { kind: "unsorted", shown: false },
    ],
  })
  const records = (t?: Partial<WholeTicket>, work = "t1"): Record<string, Record<string, unknown>> => ({
    [TICKET.id]: t ? { t1: ticket("t1", t) } : {},
    [PROJECT.id]: { p1: p },
    [CURRENT_WORK.id]: { w: { id: "w", ticket: work, ...(work === "none" ? {} : { afterSwitch: "start" }) } },
  })
  const activity = (r: ReturnType<typeof records>) => workroomActivityOf(CORE_CATALOG, r, "w")
  expect(activity(records({ lane: "doing", assignees: ["w"] }))).toBe("working")
  expect(activity(records({ lane: "doing", assignees: ["w"] }, "none"))).toBe("idle")
  expect(activity(records())).toBe("idle")
  expect(activity(records({ lane: "todo", assignees: ["w"] }))).toBe("idle")
  expect(activity(records({ lane: "doing", assignees: ["x", "w"] }))).toBe("working")
  expect(activity(records({ lane: "doing", assignees: ["x"] }))).toBe("idle")
})

test("作業の様子を答える種類が無ければ unknown", () => {
  expect(workroomActivityOf({ ...CORE_CATALOG, subjects: new Map() }, {}, "w")).toBe("unknown")
})

test("プロジェクトの並びにあるプロジェクトのチケットだけを残す（閉じたプロジェクト・出していないプロジェクトのチケットは数えない）", () => {
  const list = [ticket("a", { project: "p1" }), ticket("b", { project: "p2" }), ticket("c", { project: "gone" })]
  const open = orderedProjects([project("p1"), project("p2", { closed: true })], [])
  expect(ticketsOfProjects(list, open).map(t => t.id)).toEqual(["a"])
  expect(ticketsOfProjects(list, []).map(t => t.id)).toEqual([])
})

test("絞りのプロジェクトの選びから、閉じたプロジェクトだけを外す（外す物が無ければ同じ絞り）", () => {
  const projects = [project("p1"), project("p2", { closed: true })]
  const chosen = { ...NO_FILTER, projects: ["p1", "p2", "unknown"], tags: ["bug"] }
  expect(withoutClosedChoices(chosen, projects)).toEqual({ ...chosen, projects: ["p1", "unknown"] })
  const open = { ...NO_FILTER, projects: ["p1"] }
  expect(withoutClosedChoices(open, projects)).toBe(open)
})
