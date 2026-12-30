// ワークルームごとの行（base/participant/rows.ts の workroomRows・adminRoomOf）と、アクションが引く管理者（adminWorkroom・isAdminActor）
import { expect, test } from "bun:test"
import { NO_WORKROOM } from "../../../web/src/core/actor"
import {
  ADMIN_MARK,
  adminWorkroom,
  isAdminActor,
  type Participant,
  type Workroom,
} from "../../../web/src/plugins/base/participant"
import { NO_EFFORT } from "../../../web/src/plugins/base/participant/live"
import {
  adminRoomOf,
  NO_BRANCH,
  NO_MODEL,
  NO_OCCUPANT,
  NOT_CALLED,
  NOT_REQUESTED,
  workroomRows,
} from "../../../web/src/plugins/base/participant/rows"

const room = (id: string, name = id): Workroom => ({ id, name, bird: "@matomezu/base:bird-kind-inko", createdAt: "t" })
const person = (id: string, workroom: string): Participant => ({
  id,
  state: "joined",
  ai: "claude",
  model: "opus-5",
  env: "wsl-linux",
  sessionName: "",
  link: `l-${id}`,
  workroom,
  requestedAt: "t",
  joinedAt: "t",
})
const input = (over: Partial<Parameters<typeof workroomRows>[0]> = {}) => ({
  rooms: [room("a"), room("b"), room("c")],
  participants: [person("pa", "a"), person("pb", "b")],
  admin: undefined,
  ready: ["pa"],
  live: {},
  denials: [],
  calls: {},
  activities: {},
  ...over,
})

test("行はワークルームの作った順で、管理者のワークルームだけ先頭。空室・準備中・参加済みの様子と管理者かを持つ", () => {
  const rows = workroomRows(input({ admin: "c" }))
  expect(rows.map(r => r.room.id)).toEqual(["c", "a", "b"])
  expect(rows.map(r => [r.room.id, r.state, r.admin])).toEqual([
    ["c", "empty", true],
    ["a", "ready", false],
    ["b", "preparing", false],
  ])
})

test("モデルは AI のフックが知らせた今のモデルを先に、effort とブランチと最後に呼ばれた時刻は知らされた参加者だけが持つ。空室は持たない", () => {
  const rows = workroomRows(
    input({
      live: { pa: { model: "opus-5.5", effort: "high", branch: "feat/x", repository: "none" } },
      calls: { pa: "2026-11-12T01:00:00.000Z" },
    }),
  )
  const a = rows.find(r => r.room.id === "a")
  expect(a).toMatchObject({
    model: "opus-5.5",
    effort: "high",
    branch: "feat/x",
    repository: "none",
    calledAt: "2026-11-12T01:00:00.000Z",
  })
  const b = rows.find(r => r.room.id === "b")
  expect(b?.model).toBe("opus-5")
  expect(b).toMatchObject({ effort: NO_EFFORT, branch: NO_BRANCH, repository: "unknown", calledAt: NOT_CALLED })
  const c = rows.find(r => r.room.id === "c")
  expect(c).toMatchObject({
    model: NO_MODEL,
    effort: NO_EFFORT,
    branch: NO_BRANCH,
    calledAt: NOT_CALLED,
    participant: NO_OCCUPANT,
  })
})

test("練習用の AI は、参加の知らせが無くても準備中にしない", () => {
  const tourAI = { ...person("pc", "c"), ai: "matomezu-tour", model: "" } as Participant
  const rows = workroomRows(input({ participants: [tourAI], ready: [] }))
  expect(rows.find(row => row.room.id === "c")?.state).toBe("ready")
  // 同じ名前を名乗る本物の AI は、参加の知らせを待つ
  const named = workroomRows(input({ participants: [{ ...tourAI, model: "opus" } as Participant], ready: [] }))
  expect(named.find(row => row.room.id === "c")?.state).not.toBe("ready")
})

test("受け入れていない参加者（要求中）はワークルームに入っていないので、行に出ない", () => {
  const requested: Participant = { ...person("pc", "c"), state: "requested" }
  const { workroom: _, joinedAt: __, ...rest } = requested
  const rows = workroomRows(input({ participants: [{ ...rest, state: "requested" } as Participant] }))
  expect(rows.every(r => r.state === "empty")).toBe(true)
})

test("管理者の印が none・後任待ち・無いなら、管理者は無い", () => {
  expect(adminRoomOf({ workroom: "a" })).toBe("a")
  expect(adminRoomOf({ workroom: "none" })).toBeUndefined()
  expect(adminRoomOf({ workroom: "successor" })).toBeUndefined()
  expect(adminRoomOf(undefined)).toBeUndefined()
})

test("アクションは、読んだ管理者の印から管理者のワークルームを引く（決め方は adminRoomOf と同じ）", () => {
  const ctx = (workroom?: string) => ({
    records: workroom === undefined ? {} : { [ADMIN_MARK.id]: { admin: { id: "admin", workroom } } },
  })
  expect(adminWorkroom(ctx("a") as never)).toBe("a")
  expect(adminWorkroom(ctx("none") as never)).toBe(NO_WORKROOM)
  expect(adminWorkroom(ctx("successor") as never)).toBe(NO_WORKROOM)
  expect(adminWorkroom(ctx() as never)).toBe(NO_WORKROOM)
  // 管理者のワークルームに入っている AI だけが管理者
  expect(isAdminActor({ kind: "ai", workroom: { id: "a" } }, ctx("a") as never)).toBe(true)
  expect(isAdminActor({ kind: "ai", workroom: { id: "b" } }, ctx("a") as never)).toBe(false)
  expect(isAdminActor({ kind: "user" }, ctx("a") as never)).toBe(false)
  expect(isAdminActor({ kind: "ai", workroom: { id: "a" } }, ctx("none") as never)).toBe(false)
})

test("行は、ワークルームの作業の様子を持ち、知らされていなければ unknown", () => {
  const rows = workroomRows(input({ activities: { a: "working", b: "idle" } }))
  expect(rows.map(r => r.activity)).toEqual(["working", "idle", "unknown"])
})

test("その名前で入りたいと頼んでいる要求中の参加者がいれば、行はいちばん新しい頼んだ時刻を持つ。名前の違うワークルームと、受け入れた参加者は数えない", () => {
  const asking = (id: string, wantedName: string, requestedAt: string): Participant => {
    const { workroom: _, joinedAt: __, ...rest } = person(id, "c")
    return { ...rest, state: "requested", wantedName, requestedAt }
  }
  const rows = workroomRows(
    input({
      participants: [
        person("pa", "a"),
        asking("p1", "c", "2026-11-17T01:00:00.000Z"),
        asking("p2", "c", "2026-11-17T02:00:00.000Z"),
        asking("p3", "a", "2026-11-17T03:00:00.000Z"),
      ],
    }),
  )
  expect(rows.map(r => [r.room.id, r.requestedAt])).toEqual([
    ["a", "2026-11-17T03:00:00.000Z"],
    ["b", NOT_REQUESTED],
    ["c", "2026-11-17T02:00:00.000Z"],
  ])
})

test("起動し直さないと更新が入らないと知らされた参加者の行だけが restart を持ち、ほかと空室は none", () => {
  const rows = workroomRows(input({ live: { pa: { pendingUpdate: "restart" } } }))
  expect(rows.find(r => r.room.id === "a")?.pendingUpdate).toBe("restart")
  expect(rows.find(r => r.room.id === "b")?.pendingUpdate).toBe("none")
  expect(rows.find(r => r.room.id === "c")?.pendingUpdate).toBe("none")
})

test("停滞していると知らされた参加者の行だけが stalled を持ち、ほかと空室は持たない", () => {
  const rows = workroomRows(input({ live: { pa: { stalled: true } } }))
  expect(rows.find(r => r.room.id === "a")?.stalled).toBe(true)
  expect(rows.find(r => r.room.id === "b")?.stalled).toBe(false)
  expect(rows.find(r => r.room.id === "c")?.stalled).toBe(false)
})

test("参加者のレコードがこの窓に届かない（ビジターの窓）なら、どの行も様子が分からない（unknown）", () => {
  const rows = workroomRows(input({ participants: [], ready: [], unreached: true }))
  expect(rows.map(r => [r.room.id, r.state])).toEqual([
    ["a", "unknown"],
    ["b", "unknown"],
    ["c", "unknown"],
  ])
})

test("未配達のメッセージ（AI 未達）の数は、知らされた参加者の行だけが持ち、ほかと空室は 0", () => {
  const rows = workroomRows(input({ live: { pa: { waitingWakes: 3 } } }))
  expect(rows.find(r => r.room.id === "a")?.waitingWakes).toBe(3)
  expect(rows.find(r => r.room.id === "b")?.waitingWakes).toBe(0)
  expect(rows.find(r => r.room.id === "c")?.waitingWakes).toBe(0)
})

test("許可を待っているかは、知らされた参加者の行だけが持ち、ほかと空室は偽", () => {
  const rows = workroomRows(input({ live: { pa: { askingPermission: true } } }))
  expect(rows.find(r => r.room.id === "a")?.askingPermission).toBe(true)
  expect(rows.find(r => r.room.id === "b")?.askingPermission).toBe(false)
  expect(
    workroomRows(input({ denials: [{ id: "t1", participant: "pa", at: "t" }] })).find(r => r.room.id === "a")
      ?.toolDenied,
  ).toBe(true)
  expect(rows.find(r => r.room.id === "c")?.askingPermission).toBe(false)
})

test("通り道が切れたまま作業中かは、知らされた参加者の行だけが持つ", () => {
  const rows = workroomRows(input({ live: { pa: { wake: "lost", workingUnreached: true } } }))
  expect(rows.map(r => [r.room.id, r.workingUnreached]).filter(([, w]) => w)).toEqual([["a", true]])
})
