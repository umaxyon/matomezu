// 郵便を書く決まり（認可ステップ mail-kind-owner）: base の外のプラグインのアクションは、自分のプラグインが定義した種類の郵便だけを足し、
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
const keeps = (action: string, before: unknown, after: unknown, subject: string = MAIL.id) =>
  MAIL_KIND_OWNER.keeps?.({ kind: "record", action: { id: action }, subject, before, after } as never, {} as never)

test("外のプラグインは、自分の種類の郵便を足し、props だけを直せる", () => {
  expect(keeps("@ex/tour:offer", "none", mail(OWN))).toBe(true)
  expect(keeps("@ex/tour:withdraw", mail(OWN), mail(OWN, { props: { n: 2 } }))).toBe(true)
})

test("外のプラグインは、ほかの種類の郵便を足せず、種類を替えられず、props の外を直せず、消せない", () => {
  expect(keeps("@ex/tour:offer", "none", mail("@matomezu/base:letter"))).toBe(false)
  expect(keeps("@ex/tour:offer", mail("@matomezu/base:letter"), mail(OWN))).toBe(false)
  expect(keeps("@ex/tour:offer", mail(OWN), mail(OWN, { seenAt: "t2" }))).toBe(false)
  expect(keeps("@ex/tour:offer", mail(OWN), "removed")).toBe(false)
})

test("base のアクションと、郵便でないレコードは問わない", () => {
  expect(keeps("@matomezu/base:mail-remove", mail(OWN), "removed")).toBe(true)
  expect(keeps("@ex/tour:offer", "none", { id: "x" }, "@ex/tour:other")).toBe(true)
})
