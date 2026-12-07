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
  order: 1,
  senderKind: "ai",
  props: { n: 1 },
  ...over,
})
const OWN = "@ex/tour:tour"
const AI = { kind: "ai", workroom: { id: "r1" } }
const keeps = (action: string, before: unknown, after: unknown, subject: string = MAIL.id, actor: unknown = AI) =>
  MAIL_KIND_OWNER.keeps?.({ kind: "record", action: { id: action }, actor, subject, before, after } as never)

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

test("base 以外のプラグインが足す郵便は、送り手が行った者と合い、見た印を持たない", () => {
  expect(
    keeps("@ex/tour:offer", "none", mail(OWN, { sender: { participant: "p", workroom: "r1", bird: "inko" } })),
  ).toBe(true)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { senderKind: "user" }))).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { fromHost: "h2" }))).toBe(false)
  expect(
    keeps("@ex/tour:offer", "none", mail(OWN, { sender: { participant: "p", workroom: "r2", bird: "inko" } })),
  ).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { seenAt: "t" }))).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { visitedAt: "t" }))).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN), MAIL.id, { kind: "user" })).toBe(false)
  expect(keeps("@ex/tour:offer", "none", mail(OWN, { senderKind: "user" }), MAIL.id, { kind: "user" })).toBe(true)
})

test("base のアクションと、郵便でないレコードは問わない", () => {
  expect(keeps("@matomezu/base:mail-remove", mail(OWN), "removed")).toBe(true)
  expect(keeps("@ex/tour:offer", "none", { id: "x" }, "@ex/tour:other")).toBe(true)
})
