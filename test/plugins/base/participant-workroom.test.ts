// 参加ダイアログと参加者リストの見方: 引き継げるワークルーム（空室か、いる参加者が生きていないワークルーム）と、名前が使われているか、受け入れのダイアログの判断（joinChoice）、画面に出すモデル、ワークルームの行

import { expect, test } from "bun:test"
import { shownModel } from "../../../web/src/plugins/base/participant/live"
import { requestRows } from "../../../web/src/plugins/base/participant/request"
import { isAdminParticipant, NO_OCCUPANT, workroomRows } from "../../../web/src/plugins/base/participant/rows"
import {
  joinChoice,
  NO_SUBMIT,
  nameInUse,
  occupantOf,
  START_NEW,
  takeable,
} from "../../../web/src/plugins/base/participant/workroom"

const room = (id: string, name: string) =>
  ({ id, name, bird: "@matomezu/base:bird-kind-inko", createdAt: "t" }) as never
const joined = (id: string, workroom: string) => ({ id, state: "joined", workroom }) as never
const rooms = [room("r1", "桜"), room("r2", "梅"), room("r3", "松")]
const people = [joined("a", "r1"), joined("b", "r2")]
const alive = (p: { calledAt: string; wake: string }) => p.calledAt === "now" || p.wake === "reaches"
const presences =
  (calls: Record<string, string>, wakes: Record<string, "reaches"> = {}) =>
  (id: string) => ({ calledAt: calls[id] ?? "none", wake: wakes[id] ?? ("none" as const) })

test("引き継げるワークルームは、空室と、いる参加者が生きていないワークルーム。生きている参加者のいるワークルームは引き継げない", () => {
  expect(takeable(rooms, people, presences({ a: "now", b: "old" }), alive, 0).map(r => r.id)).toEqual(["r2", "r3"])
  expect(takeable(rooms, people, presences({}), alive, 0).map(r => r.id)).toEqual(["r1", "r2", "r3"])
  expect(takeable(rooms, people, presences({}, { b: "reaches" }), alive, 0).map(r => r.id)).toEqual(["r1", "r3"])
})

test("ワークルームにいる参加者を引く。名前が使われているかは、前後の空白を除いた名前で、空の名前は使われていない", () => {
  expect(occupantOf(people, rooms[0] as never)?.id).toBe("a")
  expect(occupantOf(people, rooms[2] as never)).toBeUndefined()
  expect(nameInUse(rooms, " 桜 ")?.id).toBe("r1")
  expect(nameInUse(rooms, "竹")).toBeUndefined()
  expect(nameInUse(rooms, "  ")).toBeUndefined()
})

test("画面に出すモデルは、フックが知らせたモデルを先に、無ければ参加を頼んだときのモデル", () => {
  const p = { id: "a", model: "opus" } as never
  expect(shownModel(p, { model: "sonnet", branch: "main" })).toBe("sonnet")
  expect(shownModel(p, { branch: "main" })).toBe("opus")
  expect(shownModel(p, undefined)).toBe("opus")
})

test("参加要求の中身のモデルも、フックが知らせたモデルを先に、無ければ AI が名乗ったモデル", () => {
  const p = { id: "a", ai: "antigravity-client", model: "Gemini", env: "wsl", sessionName: "" } as never
  const values = (live?: { model?: string; effort?: string }) => requestRows(p, live, key => key).map(r => r.value)
  expect(values({ model: "gemini-4-neon" })).toEqual(["antigravity-client", "gemini-4-neon", "wsl"])
  expect(values({ model: "gemini-4-neon", effort: "high" })[1]).toBe("gemini-4-neon · high")
  expect(values()).toEqual(["antigravity-client", "Gemini", "wsl"])
})

test("ワークルームの行は、ワークルームごとにいる参加者を並べ、管理者の印が指すワークルームが管理者。要求中の参加者は並べない", () => {
  const all = [...people, { id: "q", state: "requested" } as never]
  const rooms3 = workroomRows({
    rooms,
    participants: all,
    admin: "r1",
    ready: [],
    live: {},
    denials: [],
    calls: {},
    activities: {},
  })
  expect(rooms3.map(r => (r.participant !== NO_OCCUPANT ? r.participant.id : NO_OCCUPANT))).toEqual([
    "a",
    "b",
    NO_OCCUPANT,
  ])
  expect(rooms3[0]?.admin).toBe(true)
  expect([people[0], people[1]].map(p => isAdminParticipant(p as never, "r1"))).toEqual([true, false])
})

// 受け入れのダイアログの判断の入力: 桜（r1）は生きている参加者のワークルーム、梅（r2）と松（r3）は引き継げる
const choose = (over: Partial<Parameters<typeof joinChoice>[0]>) =>
  joinChoice({
    mode: "new",
    rooms,
    quiet: [rooms[1], rooms[2]] as never,
    name: "",
    chosen: undefined,
    allowedNew: true,
    allowedAccept: true,
    ...over,
  })

test("新しく始めるとき: 使われていない名前なら、OK を押せて、そのまま新しく始める", () => {
  const c = choose({ name: " 竹 " })
  expect(c).toEqual({ inUse: false, sameQuiet: undefined, ready: true, submit: START_NEW })
})

test("新しく始めるとき: 空の名前・生きている参加者のワークルームの名前・行えない受け入れでは、OK を押せない", () => {
  expect(choose({ name: "  " }).ready).toBe(false)
  const used = choose({ name: "桜" })
  expect(used.inUse).toBe(true)
  expect(used.ready).toBe(false)
  expect(choose({ name: "竹", allowedNew: false }).ready).toBe(false)
})

test("新しく始めるとき: 引き継げるワークルームの名前なら、OK で、引き継ぐか消して新しく始めるかを確かめる", () => {
  const c = choose({ name: "梅" })
  expect(c.inUse).toBe(false)
  expect(c.sameQuiet?.id).toBe("r2")
  expect(c.ready).toBe(true)
  expect(c.submit).toEqual({ confirm: rooms[1] as never, discardable: true })
})

test("引き継ぐとき: 一覧で選んでいれば、OK で、引き継ぐかを確かめる（消すは選べない）。選んでいないか行えなければ、OK を押せない", () => {
  const c = choose({ mode: "takeover", chosen: rooms[2] as never, name: "桜" })
  expect(c.ready).toBe(true)
  expect(c.submit).toEqual({ confirm: rooms[2] as never, discardable: false })
  const none = choose({ mode: "takeover" })
  expect(none.ready).toBe(false)
  expect(none.submit).toBe(NO_SUBMIT)
  expect(choose({ mode: "takeover", chosen: rooms[2] as never, allowedAccept: false }).ready).toBe(false)
})
