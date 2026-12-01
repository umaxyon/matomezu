// 参加ダイアログと参加者リストの見方: 引き継げるワークルーム（空室か、いる参加者が生きていないワークルーム）と、名前が使われているか、画面に出すモデル、ワークルームの行

import { expect, test } from "bun:test"
import { shownModel } from "../../../web/src/plugins/base/participant/live"
import { isAdminParticipant, NO_OCCUPANT, workroomRows } from "../../../web/src/plugins/base/participant/rows"
import { nameInUse, occupantOf, takeable } from "../../../web/src/plugins/base/participant/workroom"

const room = (id: string, name: string) => ({ id, name, bird: "inko", createdAt: "t" }) as never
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

test("ワークルームの行は、ワークルームごとにいる参加者を並べ、管理者の印が指すワークルームが管理者。要求中の参加者は並べない", () => {
  const all = [...people, { id: "q", state: "requested" } as never]
  const rooms3 = workroomRows({ rooms, participants: all, admin: "r1", ready: [], live: {}, calls: {}, activities: {} })
  expect(rooms3.map(r => (r.participant !== NO_OCCUPANT ? r.participant.id : NO_OCCUPANT))).toEqual([
    "a",
    "b",
    NO_OCCUPANT,
  ])
  expect(rooms3[0]?.admin).toBe(true)
  expect([people[0], people[1]].map(p => isAdminParticipant(p as never, "r1"))).toEqual([true, false])
})
