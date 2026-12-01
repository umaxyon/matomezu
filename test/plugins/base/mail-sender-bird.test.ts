// 郵便の送り手の鳥: 送り手が今も参加しているときだけ、送った時の鳥と配色を出す
import { expect, test } from "bun:test"
import { mailSenderBird } from "../../../web/src/plugins/base/mail/bookmark-display"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import type { Participant } from "../../../web/src/plugins/base/participant"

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
const participant = (id: string, state: Participant["state"]) => ({ id, state }) as Participant

test("送り手が参加していれば、送った時の鳥と配色", () => {
  const sender: NonNullable<Mail["sender"]> = { participant: "p1", workroom: "w1", bird: "inko" }
  expect(mailSenderBird(mail(sender), [participant("p1", "joined")])).toEqual(sender)
})

test("送り手が退室した・参加を頼んでいるだけなら、鳥は無い", () => {
  const sender = { participant: "p1", workroom: "w1", bird: "inko" } as const
  expect(mailSenderBird(mail(sender), [])).toBeNull()
  expect(mailSenderBird(mail(sender), [participant("p1", "requested")])).toBeNull()
})

test("送り手の無い郵便（利用者が送った物など）には、鳥は無い", () => {
  expect(mailSenderBird(mail(), [participant("p1", "joined")])).toBeNull()
})
