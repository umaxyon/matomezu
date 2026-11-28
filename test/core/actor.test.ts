// アクター: 利用者か AI かペアリングしたホストか。読む所は isAI・isUser を通し、外から来る形は actorOfWire でアクターにする
import { expect, test } from "bun:test"
import {
  type Actor,
  AI,
  AI_VISITOR,
  actorOfWire,
  canAct,
  isAI,
  isPairedHost,
  isUser,
  isVisitor,
  NO_WORKROOM,
  PAIRED_HOST,
  USER,
  workroomOfActor,
} from "../../web/src/core/actor"
import { stopsOnEditLock } from "../../web/src/core/def/action"

test("利用者と AI は別のアクターで、isAI・isUser が答える", () => {
  expect([isAI(USER), isUser(USER)]).toEqual([false, true])
  expect([isAI(AI), isUser(AI)]).toEqual([true, false])
})

const wired = (wire: Parameters<typeof actorOfWire>[0]): Actor => {
  const actor = actorOfWire(wire)
  if (!actor) throw new Error("refused")
  return actor
}

test('外から来た印は、"ai" なら AI、無ければ利用者', () => {
  expect(canAct(wired({ kind: "ai", workroom: "w1" }))).toBe(true)
  expect(wired({ kind: "ai", workroom: "w1" })).toEqual({ kind: "ai", workroom: { id: "w1" } })
  expect(isAI(wired({ kind: "ai" })) && !canAct(wired({ kind: "ai" }))).toBe(true)
  expect(isUser(wired(undefined))).toBe(true)
  expect(isUser(wired({ kind: "user" }))).toBe(true)
})

test("ペアリングしたホストはホストの id を持って来て、書けるが利用者でも AI でもない。ホストの id が無い物と知らない種類は null", () => {
  expect(wired({ kind: "paired-host", hostId: "h1" })).toEqual({ kind: "paired-host", hostId: "h1" })
  expect([isPairedHost(PAIRED_HOST), isUser(PAIRED_HOST), isAI(PAIRED_HOST), canAct(PAIRED_HOST)]).toEqual([
    true,
    false,
    false,
    true,
  ])
  expect([isVisitor(PAIRED_HOST), workroomOfActor(PAIRED_HOST)]).toEqual([false, NO_WORKROOM])
  expect(actorOfWire({ kind: "paired-host", hostId: "" })).toBeNull()
  expect(actorOfWire({ kind: "robot" } as unknown as Parameters<typeof actorOfWire>[0])).toBeNull()
})

test("ビジターは as が visitor の印から来る（ワークルームの id が一緒にあっても as が勝つ）。書けず、入っているワークルームも無い", () => {
  expect(wired({ kind: "ai", as: "visitor" })).toEqual(AI_VISITOR)
  expect(wired({ kind: "ai", workroom: "w1", as: "visitor" })).toEqual(AI_VISITOR)
  expect([canAct(AI_VISITOR), isVisitor(AI_VISITOR), workroomOfActor(AI_VISITOR)]).toEqual([false, true, NO_WORKROOM])
  expect([canAct(AI), isVisitor(AI), workroomOfActor(AI)]).toEqual([true, false, "room"])
  expect([canAct(USER), isVisitor(USER), workroomOfActor(USER)]).toEqual([true, false, NO_WORKROOM])
})

test("編集ロックで止まるのは、利用者でない者（AI・ペアリングしたホスト）と、lockedForUser のアクション", () => {
  expect([USER, AI, PAIRED_HOST].map(a => stopsOnEditLock(undefined, a))).toEqual([false, true, true])
  expect(stopsOnEditLock({ lockedForUser: true }, USER)).toBe(true)
})
