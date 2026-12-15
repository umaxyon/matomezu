// 郵便の送り手の鳥: 送り手のワークルームに今入っている参加者がいる（再 join で引き継いだ参加者も含む）ときだけ、送り手のワークルームの今の鳥と配色を出す。しおりの色も、そのワークルームの今の色
import { expect, test } from "bun:test"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { mailBookmarksOf, mailSenderBird } from "../../../web/src/plugins/base/mail/bookmark-display"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import type { Participant, Workroom } from "../../../web/src/plugins/base/participant"
import { BUILTIN_UI } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"

const catalog = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, books: [], lang: "ja", plugins: BUILTIN_UI })
  .catalog.core
const RED = "@matomezu/base:bird-palette-inko-red"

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
// 要求中の参加者はワークルームを持たない
const participant = (id: string, state: Participant["state"], workroom = "w1") =>
  (state === "joined" ? { id, state, workroom } : { id, state }) as Participant
const room = (palette?: Workroom["palette"]): Workroom =>
  ({
    id: "w1",
    name: "sub6_work",
    bird: "@matomezu/base:bird-kind-suzume",
    createdAt: "t",
    ...(palette ? { palette } : {}),
  }) as Workroom
const sender = { participant: "p1", workroom: "w1" }

test("送り手が参加していれば、送り手のワークルームの今の鳥と配色", () => {
  expect(mailSenderBird(mail(sender), [participant("p1", "joined")], [room()])).toEqual({
    bird: "@matomezu/base:bird-kind-suzume",
    palette: undefined,
  })
  expect(mailSenderBird(mail(sender), [participant("p1", "joined")], [room(RED)])?.palette).toBe(RED)
})

test("再 join で同じワークルームを引き継いだ参加者がいれば、送った参加者がもういなくても鳥を出す", () => {
  const rejoined = [participant("p2", "joined")]
  expect(mailSenderBird(mail(sender), rejoined, [room()])?.bird).toBe("@matomezu/base:bird-kind-suzume")
  expect(mailBookmarksOf(catalog, [mail(sender)], rejoined, [room()])[0]?.bird?.bird).toBe(
    "@matomezu/base:bird-kind-suzume",
  )
})

test("ワークルームが空室・要求中の参加者だけ・ほかのワークルームの参加者だけ・ワークルームが消えたなら、鳥は無い", () => {
  expect(mailSenderBird(mail(sender), [], [room()])).toBeNull()
  expect(mailSenderBird(mail(sender), [participant("p2", "joined", "w2")], [room()])).toBeNull()
  expect(mailSenderBird(mail(sender), [participant("p1", "requested")], [room()])).toBeNull()
  expect(mailSenderBird(mail(sender), [participant("p1", "joined")], [])).toBeNull()
})

test("送り手の無い郵便（利用者が送った物など）には、鳥は無い", () => {
  expect(mailSenderBird(mail(), [participant("p1", "joined")], [room()])).toBeNull()
})

test("しおりの色は、ワークルームが空室でもワークルームの今の色。ワークルームが消えたら色は無い", () => {
  const [left] = mailBookmarksOf(catalog, [mail(sender)], [], [room()])
  expect(left?.bird).toBeNull()
  expect(left?.color).toBe("#F6C631") // スズメの元の配色の旗
  expect(mailBookmarksOf(catalog, [mail(sender)], [], [room(RED)])[0]?.color).toBe("#F63743")
  expect(mailBookmarksOf(catalog, [mail(sender)], [], [])[0]?.color).toBeUndefined()
})
