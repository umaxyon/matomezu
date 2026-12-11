// タスクボードの種類の、定義の record に合う完全なレコードを組む（プロジェクトとチケットを読む所は、定義に合わない物を読まないため、確かめの入力も合わせる）
import { PROJECT, type Project } from "../web/src/plugins/taskboard/project"
import { TICKET, type Ticket } from "../web/src/plugins/taskboard/ticket"

// 定義に合うプロジェクト。over で変えたい項目だけ書く
export const fullProject = (over: Record<string, unknown> = {}): Project =>
  PROJECT.record.parse({
    id: "p",
    name: "p",
    prefix: "T-",
    closed: false,
    lanes: [{ kind: "unsorted", shown: true }],
    tags: [],
    cardSize: "medium",
    cardShows: { priority: true, volume: true },
    laneShows: { count: true },
    storyPrefix: "S",
    ...over,
  })

// 定義に合うチケット。over で変えたい項目だけ書く
export const fullTicket = (over: Record<string, unknown> = {}): Ticket =>
  TICKET.record.parse({
    id: "t",
    project: "p",
    number: 1,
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
    ...over,
  })
