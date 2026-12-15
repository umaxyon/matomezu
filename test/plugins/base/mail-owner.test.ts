// 郵便を書く決まり（認可ステップ mail-kind-owner）: base 以外のプラグインのアクションは、自分のプラグインが定義した種類の郵便だけを足し、
// その種類が決める中身（props）だけを直せる。消せない。base のアクションと、郵便でないレコードは問わない
import { expect, test } from "bun:test"
import { MAIL_KIND_OWNER } from "../../../web/src/plugins/base/mail/owner"
import { MAIL } from "../../../web/src/plugins/base/mail/subject"

const mail = (kind: string, over: Record<string, unknown> = {}) => ({
  id: "m1",
  mail: kind,
  from: "a",
  sentAt: "t",
  order: 2,
  senderKind: "ai",
  props: { n: 1 },
  ...over,
})
const OWN = "@ex/tour:tour"
const AI = { kind: "ai" }
// ワークルーム r1 に参加者 p が入っていて、郵便箱に order が 1 の郵便がある
const read = {
  find: (subject: string) =>
    subject === MAIL.id ? [mail("@matomezu/base:letter", { id: "m0", order: 1 })] : [{ id: "p", workroom: "r1" }],
  record: () => ({ id: "r1", name: "r1", bird: "@matomezu/base:bird-kind-inko", createdAt: "t" }),
}
const keeps = (action: string, before: unknown, after: unknown, subject: string = MAIL.id, actor: unknown = AI) =>
  MAIL_KIND_OWNER.keeps?.(
    { kind: "record", action: { id: action }, actor, subject, before, after } as never,
    { read } as never,
  )

test("base 以外のプラグインは、自分の種類の郵便を足し、props だけを直せる", () => {
  expect(keeps("@ex/tour:offer", "none", mail(OWN))).toBe(true)
  expect(keeps("@ex/tour:withdraw", mail(OWN), mail(OWN, { props: { n: 2 } }))).toBe(true)
})

test("base 以外のプラグインは、ほかの種類の郵便を足せず、種類を替えられず、props の外を直せず、消せない", () => {
  expect(keeps("@ex/tour:offer", "none", mail("@matomezu/base:letter"))).toBe(false)
  expect(keeps("@ex/tour:offer", mail("@matomezu/base:letter"), mail(OWN))).toBe(false)
  expect(keeps("@ex/tour:offer", mail(OWN), mail(OWN, { seenAt: "t2" }))).toBe(false)
  expect(keeps("@ex/tour:offer", mail(OWN), "removed")).toBe(false)
})

test("base 以外のプラグインが足す郵便は、送り手がアクターと合い、今ある郵便の後ろに届き、見た印を持たない", () => {
  const inR1 = { kind: "ai", workroom: { id: "r1" } }
  const sender = { participant: "p", workroom: "r1" }
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { sender }), MAIL.id, inR1)).toBe(true)
  expect(keeps("@ex/tour:offer", "none", mail(OWN), MAIL.id, inR1)).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { senderKind: "user" }))).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { fromHost: "h2" }))).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { sender: { ...sender, workroom: "r2" } }), MAIL.id, inR1)).toBe(
    false,
  )
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { order: 1 }))).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { seenAt: "t" }))).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { visitedAt: "t" }))).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN), MAIL.id, { kind: "user" })).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { senderKind: "user" }), MAIL.id, { kind: "user" })).toBe(true)
})

test("base のアクションと、郵便でないレコードは問わない", () => {
  expect(keeps("@matomezu/base:mail-remove", mail(OWN), "removed")).toBe(true)
  expect(keeps("@ex/tour:offer", "none", { id: "x" }, "@ex/tour:other")).toBe(true)
})
