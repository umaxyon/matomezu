// コントロールセンターの画面の、見た目でない決め事（participants/rows.ts・screen/frame.ts・control-center.ts の CONTENT_AREA の既定）: 一覧の下の 1 行の種類と、選んだワークルームの引き方、コンテンツエリアに出す画面の既定
import { expect, test } from "bun:test"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import {
  NO_AI_UI,
  NO_BRANCH,
  NO_CONTEXT_USE,
  NO_EFFORT,
  NO_MODEL,
  NO_OCCUPANT,
  NOT_CALLED,
  NOT_REQUESTED,
  type WorkroomRow,
} from "../../../web/src/plugins/base"
import { CONTENT_AREA } from "../../../web/src/plugins/control-center/control-center"
import {
  lastAccessOf,
  orderHeld,
  orderRows,
  pickedRow,
  rowDetail,
} from "../../../web/src/plugins/control-center/participants/rows"
import { footerOf, NO_FOOTER, namesPlacedFooter, retreatOf } from "../../../web/src/plugins/control-center/screen/frame"

const row = (state: WorkroomRow["state"], admin = false, id = "a"): WorkroomRow => ({
  room: { id, name: id, bird: "@matomezu/base:bird-kind-inko", createdAt: "t" },
  state,
  admin,
  participant: NO_OCCUPANT,
  model: NO_MODEL,
  effort: NO_EFFORT,
  branch: NO_BRANCH,
  repository: "unknown",
  aiUi: NO_AI_UI,
  calledAt: NOT_CALLED,
  wake: "none",
  requestedAt: NOT_REQUESTED,
  activity: "unknown",
  contextUse: NO_CONTEXT_USE,
  refreshModes: [],
  pendingUpdate: "none",
  stalled: false,
  waitingWakes: 0,
  askingPermission: false,
  toolDenied: false,
  workingUnreached: false,
})

test("一覧の下の 1 行は、準備中だけ文字で出し、ほかはスロットに人がいるか（様子が分からなければ unknown）を渡して任せる", () => {
  expect(rowDetail(row("empty"))).toEqual({ slot: "empty" })
  expect(rowDetail(row("empty", true))).toEqual({ slot: "empty" })
  expect(rowDetail(row("preparing"))).toBe("preparing")
  expect(rowDetail(row("ready"))).toEqual({ slot: "occupied" })
  expect(rowDetail(row("ready", true))).toEqual({ slot: "occupied" })
  expect(rowDetail(row("unknown"))).toEqual({ slot: "unknown" })
})

test("選んだワークルームは id で引き、無くなっていれば選んでいないのと同じ", () => {
  const rows = [row("ready", false, "a"), row("empty", false, "b")]
  expect(pickedRow(rows, "b")?.room.id).toBe("b")
  expect(pickedRow(rows, "gone")).toBeUndefined()
  expect(pickedRow(rows, NO_STATE)).toBeUndefined()
})

test("コンテンツエリアに出す画面は、値が無ければプロジェクト", () => {
  expect(CONTENT_AREA.default).toBe("@matomezu/control-center:projects-area")
})

test("最終アクセスの出し方は、呼ばれた時刻があればそれ、無ければ準備中か、なし", () => {
  expect(lastAccessOf({ ...row("ready"), calledAt: "2026-11-12T00:00:00.000Z" })).toBe("called")
  expect(lastAccessOf(row("preparing"))).toBe("preparing")
  expect(lastAccessOf(row("ready"))).toBe("none")
  expect(lastAccessOf(row("empty"))).toBe("none")
})

test("枠が退くのは、コンテンツエリアに出している画面が画面いっぱいを使うと名乗っている間（左の列とフッタフレーム）と、フッタフレームを出さない画面を出している間（フッタフレームだけ）", () => {
  expect(retreatOf(false, true)).toEqual({ left: true, footer: true }) // フッタフレームを出さない画面の最大化
  expect(retreatOf(true, true)).toEqual({ left: true, footer: true }) // 郵便箱の最大化・プロジェクトの中身の最大化
  expect(retreatOf(false, false)).toEqual({ left: false, footer: true }) // フッタフレームを出さない画面を出している
  expect(retreatOf(true, false)).toEqual({ left: false, footer: false })
})

const ready = (
  id: string,
  activity: WorkroomRow["activity"],
  calledAt?: string,
  joinedAt = "2026-11-14T00:00:00.000Z",
): WorkroomRow => ({
  ...row("ready", false, id),
  participant: { id: `p-${id}`, joinedAt } as WorkroomRow["participant"],
  activity,
  ...(calledAt ? { calledAt } : {}),
})

test("列の並びは、組の順に管理者・作業中・空き（準備中も）・空室。組の中は変化（呼ばれた時刻と参加の新しいほう）の新しい順、変化の無い行と同じ時刻は作った順", () => {
  const rows = [
    { ...row("empty", false, "empty"), activity: "working" as const }, // 前のカレントチケットが残った空室
    ready("idle-old", "idle", "2026-11-14T01:00:00.000Z"),
    row("preparing", false, "prep"),
    { ...ready("boss", "idle", "2026-11-14T00:30:00.000Z"), admin: true },
    ready("work-old", "working", "2026-11-14T01:00:00.000Z"),
    ready("idle-new", "idle", "2026-11-14T03:00:00.000Z"),
    ready("work-joined", "working", undefined, "2026-11-14T02:00:00.000Z"),
    ready("work-tie", "working", "2026-11-14T01:00:00.000Z"),
  ]
  expect(orderRows(rows).map(r => r.room.id)).toEqual([
    "boss",
    "work-joined",
    "work-old",
    "work-tie",
    "idle-new",
    "idle-old",
    "prep",
    "empty",
  ])
})

test("生きていない参加者のワークルームを引き継ぐと、準備中の間も受け入れた時刻で空きの先頭に出て、下へ寄らない", () => {
  const others = [
    ready("idle-a", "idle", "2026-11-14T02:00:00.000Z"),
    ready("idle-b", "idle", "2026-11-14T01:00:00.000Z"),
  ]
  const before = [ready("room", "idle", "2026-11-14T01:30:00.000Z"), ...others]
  expect(orderRows(before).map(r => r.room.id)).toEqual(["idle-a", "room", "idle-b"])
  const accepted = "2026-11-14T05:00:00.000Z"
  const preparing: WorkroomRow = { ...ready("room", "unknown", undefined, accepted), state: "preparing" }
  expect(orderRows([preparing, ...others]).map(r => r.room.id)).toEqual(["room", "idle-a", "idle-b"])
  const joined = ready("room", "idle", undefined, accepted)
  expect(orderRows([joined, ...others]).map(r => r.room.id)).toEqual(["room", "idle-a", "idle-b"])
})

test("同じ名前の join で前の参加者が退室しても、その名前で頼まれている空室は頼まれた時刻で空きの組に並び、空室の組へ下がらない", () => {
  const others = [
    ready("idle-a", "idle", "2026-11-14T02:00:00.000Z"),
    ready("idle-b", "idle", "2026-11-14T01:00:00.000Z"),
    row("empty", false, "empty"),
  ]
  const asked: WorkroomRow = { ...row("empty", false, "room"), requestedAt: "2026-11-14T04:00:00.000Z" }
  expect(orderRows([asked, ...others]).map(r => r.room.id)).toEqual(["room", "idle-a", "idle-b", "empty"])
  const accepted = "2026-11-14T05:00:00.000Z"
  const preparing: WorkroomRow = { ...ready("room", "unknown", undefined, accepted), state: "preparing" }
  expect(orderRows([preparing, ...others]).map(r => r.room.id)).toEqual(["room", "idle-a", "idle-b", "empty"])
  const notAsked = [row("empty", false, "room"), ...others]
  expect(orderRows(notAsked).map(r => r.room.id)).toEqual(["idle-a", "idle-b", "room", "empty"])
})

test("作業の様子を答える種類が無ければ（unknown）、作業中と空きを分けずに変化の新しい順。準備中と空室はそのあと", () => {
  const rows = [
    row("empty", false, "empty"),
    row("preparing", false, "prep"),
    ready("old", "unknown", "2026-11-14T01:00:00.000Z"),
    ready("new", "unknown", "2026-11-14T03:00:00.000Z"),
  ]
  expect(orderRows(rows).map(r => r.room.id)).toEqual(["new", "old", "prep", "empty"])
})

test("並びを止めている間は、止めた時の並びのまま。新しく出た行は最後", () => {
  const rows = [row("ready", false, "a"), row("ready", false, "b"), row("ready", false, "c")]
  expect(orderHeld(rows, ["c", "a"]).map(r => r.room.id)).toEqual(["c", "a", "b"])
})

test("フッタフレームに描くフッタは、出している画面が名指して置かれている物。名指さない画面の間は前のまま、最初から名指さなければ並びの最初", () => {
  const placed = ["w", "r"]
  expect(footerOf("r", placed, NO_FOOTER)).toBe("r")
  expect(footerOf(undefined, placed, "r")).toBe("r") // 名指さない画面に替えても、退いていくフッタはそのまま
  expect(footerOf(undefined, placed, NO_FOOTER)).toBe("w")
  expect(footerOf("gone", placed, "r")).toBe("r") // 置かれていないフッタを名指したら、名指さないのと同じ
  expect(footerOf(undefined, [], NO_FOOTER)).toBe(NO_FOOTER)
  expect(namesPlacedFooter("w", placed)).toBe(true)
  expect(namesPlacedFooter("gone", placed)).toBe(false)
  expect(namesPlacedFooter(undefined, placed)).toBe(false)
})
