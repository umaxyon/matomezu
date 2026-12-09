// 郵便の送り手の鳥: 送り手のワークルームに今 joined の参加者がいる（再 join で引き継いだ参加者も含む）ときだけ、送り手のワークルームの今の鳥と配色を出す。しおりの色も、そのワークルームの今の色
import { expect, test } from "bun:test"
import { birdColors } from "../../../web/src/plugins/base/birds/colors"
import { mailBookmarksOf, mailSenderBird } from "../../../web/src/plugins/base/mail/bookmark-display"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import type { Participant, Workroom } from "../../../web/src/plugins/base/participant"

const mail = (sender?: Mail["sender"]): Mail => ({
  id: "m1",
  mail: "@matomezu/base:notice",
  from: "sub6_work",
  sentAt: "2026-12-01T00:00:00.000Z",
  props: {},
  order: 1,
  senderKind: "ai",
  ...(sender ? { sender } : {}),
})
// 参加を頼んでいるだけの参加者はワークルームを持たない
const participant = (id: string, state: Participant["state"], workroom = "w1") =>
  (state === "joined" ? { id, state, workroom } : { id, state }) as Participant
const room = (palette?: Workroom["palette"]): Workroom =>
  ({ id: "w1", name: "sub6_work", bird: "suzume", createdAt: "t", ...(palette ? { palette } : {}) }) as Workroom
const sender = { participant: "p1", workroom: "w1" }

test("送り手が参加していれば、送り手のワークルームの今の鳥と配色", () => {
  expect(mailSenderBird(mail(sender), [participant("p1", "joined")], [room()])).toEqual({
    bird: "suzume",
    palette: undefined,
  })
  expect(mailSenderBird(mail(sender), [participant("p1", "joined")], [room("inko-red")])?.palette).toBe("inko-red")
})

test("再 join で同じワークルームを引き継いだ参加者がいれば、送った参加者がもういなくても鳥を出す", () => {
  const rejoined = [participant("p2", "joined")]
  expect(mailSenderBird(mail(sender), rejoined, [room()])?.bird).toBe("suzume")
  expect(mailBookmarksOf([mail(sender)], rejoined, [room()])[0]?.bird?.bird).toBe("suzume")
})

test("ワークルームに誰もいない・参加を頼んでいるだけ・ほかのワークルームの参加者だけ・ワークルームが消えたなら、鳥は無い", () => {
  expect(mailSenderBird(mail(sender), [], [room()])).toBeNull()
  expect(mailSenderBird(mail(sender), [participant("p2", "joined", "w2")], [room()])).toBeNull()
  expect(mailSenderBird(mail(sender), [participant("p1", "requested")], [room()])).toBeNull()
  expect(mailSenderBird(mail(sender), [participant("p1", "joined")], [])).toBeNull()
})

test("送り手の無い郵便（利用者が送った物など）には、鳥は無い", () => {
  expect(mailSenderBird(mail(), [participant("p1", "joined")], [room()])).toBeNull()
})

test("しおりの色は、ワークルームに誰もいなくてもワークルームの今の色。ワークルームが消えたら色は無い", () => {
  const [left] = mailBookmarksOf([mail(sender)], [], [room()])
  expect(left?.bird).toBeNull()
  expect(left?.color).toBe(birdColors("suzume").flag)
  expect(mailBookmarksOf([mail(sender)], [], [room("inko-red")])[0]?.color).toBe(birdColors("suzume", "inko-red").flag)
  expect(mailBookmarksOf([mail(sender)], [], [])[0]?.color).toBeUndefined()
})
