// base 以外のプラグインが書けるアンサーシートとクエスチョン郵便（認可ステップ sheet-opened-by-asker）: 行った AI のワークルームの、答えのまだ無い新しいシートを足すだけで、
// 郵便は同じ書き込みで足したそのシートを指すクエスチョン郵便だけ。郵便の種類の持ち主の確かめ（mail-kind-owner）は、そのクエスチョン郵便を通し、送り手と届く順だけを確かめる
import { expect, test } from "bun:test"
import { BUILTIN } from "../../../web/src/plugins"
import { SHEET_OPENED_BY_ASKER } from "../../../web/src/plugins/base/answer-sheet/permission"
import { QUESTION_MAIL } from "../../../web/src/plugins/base/answer-sheet/question-mail"
import { ANSWER_SHEET } from "../../../web/src/plugins/base/answer-sheet/sheet"
import { MAIL_KIND_OWNER } from "../../../web/src/plugins/base/mail/owner"
import { MAIL } from "../../../web/src/plugins/base/mail/subject"
import { assemble, type Plugin } from "../../../web/src/store/plugin"
import { BUILTIN_PARTS } from "../../support"

const ASK = "@ex/ask:ask"
const AI = { kind: "ai", workroom: { id: "r1" } }
const sheet = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  book: "b1",
  binder: "q1",
  pageType: "@ex/ask:question",
  workroom: "r1",
  state: "answering",
  answers: {},
  openedAt: "t",
  ...over,
})
const questionMail = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  mail: QUESTION_MAIL.id,
  from: "r1",
  sentAt: "t",
  order: 2,
  senderKind: "ai",
  sender: { participant: "p", workroom: "r1" },
  to: { book: "b1", page: "p1" },
  props: { sheet: "s1", title: "問い" },
  ...over,
})

// 書く前の読み口 before と、同じ書き込みで足したシート added を重ねた後の読み口
function readers(before: readonly Record<string, unknown>[], added: readonly Record<string, unknown>[]) {
  const reader = (sheets: readonly Record<string, unknown>[]) => ({
    record: (subject: string, id: string) =>
      subject === ANSWER_SHEET.id
        ? sheets.find(s => s.id === id)
        : { id: "r1", name: "r1", bird: "@matomezu/base:bird-kind-inko", createdAt: "t" },
    find: (subject: string, where: readonly { key: string; eq: string }[]) =>
      subject === ANSWER_SHEET.id
        ? sheets.filter(s => where.every(w => s[w.key] === w.eq))
        : subject === MAIL.id
          ? [{ id: "m0", mail: "@matomezu/base:letter", order: 1 }]
          : [{ id: "p", workroom: "r1" }],
  })
  return { read: reader(before), readAfter: reader([...before, ...added]) }
}

const keeps = (
  subject: string,
  before: unknown,
  after: unknown,
  options: {
    action?: string
    asksDeliveryReview?: true
    actor?: unknown
    sheetsBefore?: Record<string, unknown>[]
    added?: Record<string, unknown>[]
  } = {},
) =>
  SHEET_OPENED_BY_ASKER.keeps?.(
    {
      kind: "record",
      action: { id: options.action ?? ASK, asksDeliveryReview: options.asksDeliveryReview },
      actor: options.actor ?? AI,
      subject,
      before,
      after,
    } as never,
    readers(options.sheetsBefore ?? [], options.added ?? [after as Record<string, unknown>]) as never,
  )

test("base 以外のプラグインは、行った AI のワークルームの、答えのまだ無い新しいシートを開ける", () => {
  expect(keeps(ANSWER_SHEET.id, "none", sheet())).toBe(true)
})

test("base 以外のプラグインは、ほかのワークルームのシート・答えや相談の入ったシート・閉じたシートを開けず、シートを変えも消しもできず、AI でない者は開けない", () => {
  expect(keeps(ANSWER_SHEET.id, "none", sheet({ workroom: "r2" }))).toBe(false)
  expect(keeps(ANSWER_SHEET.id, "none", sheet({ answers: { p1: { text: "a" } } }))).toBe(false)
  expect(keeps(ANSWER_SHEET.id, "none", sheet({ state: "submitted", settledAt: "t" }))).toBe(false)
  expect(keeps(ANSWER_SHEET.id, sheet(), sheet({ answers: { p1: { text: "a" } } }))).toBe(false)
  expect(keeps(ANSWER_SHEET.id, sheet(), "removed")).toBe(false)
  expect(keeps(ANSWER_SHEET.id, "none", sheet(), { actor: { kind: "user" } })).toBe(false)
})

test("納品の確認付きのシートを開けるのは、asksDeliveryReview を名乗るアクションだけ", () => {
  const added = sheet({ delivery: { page: "p1", choice: "c1" } })
  expect(keeps(ANSWER_SHEET.id, "none", added)).toBe(false)
  expect(keeps(ANSWER_SHEET.id, "none", added, { action: "@matomezu/tour:tour-offer" })).toBe(false)
  expect(keeps(ANSWER_SHEET.id, "none", added, { asksDeliveryReview: true })).toBe(true)
})

test("納品の確認付きのシートを開ける名乗り（asksDeliveryReview）は、ビルトインプラグインだけが書ける（追加プラグインが書けば E470）", () => {
  const action = BUILTIN_PARTS.actions.find(a => a.asksDeliveryReview)
  if (!action) throw new Error("no action asks for delivery review")
  const { aiJoinedHint: _, ...rest } = action
  const plugin = { id: "@ex/keep", actions: [{ ...rest, id: "@ex/keep:ask" }] } as unknown as Plugin
  expect(() => assemble(BUILTIN, [plugin])).toThrow("E470")
})

test("base 以外のプラグインは、答えている途中のシートの在るクエスチョンに、もう 1 つシートを開けない", () => {
  expect(keeps(ANSWER_SHEET.id, "none", sheet(), { sheetsBefore: [sheet({ id: "s0" })] })).toBe(false)
  expect(keeps(ANSWER_SHEET.id, "none", sheet(), { sheetsBefore: [sheet({ id: "s0", state: "cancelled" })] })).toBe(
    true,
  )
})

test("base 以外のプラグインが足せるクエスチョン郵便は、同じ書き込みで開いた自分のシートを指す物だけ", () => {
  const opened = { added: [sheet()] }
  expect(keeps(MAIL.id, "none", questionMail(), opened)).toBe(true)
  expect(keeps(MAIL.id, "none", questionMail(), { added: [] })).toBe(false)
  expect(keeps(MAIL.id, "none", questionMail(), { sheetsBefore: [sheet()], added: [] })).toBe(false)
  expect(keeps(MAIL.id, "none", questionMail({ to: { book: "b2", page: "p1" } }), opened)).toBe(false)
  expect(keeps(MAIL.id, "none", questionMail(), { added: [sheet({ workroom: "r2" })] })).toBe(false)
})

test("base のアクションと、アンサーシートでもクエスチョン郵便でもないレコードは問わない", () => {
  expect(keeps(ANSWER_SHEET.id, sheet(), "removed", { action: "@matomezu/base:answer-sheet-settle" })).toBe(true)
  expect(keeps(MAIL.id, "none", questionMail({ mail: "@ex/ask:note" }))).toBe(true)
  expect(keeps("@ex/ask:other", "none", { id: "x" })).toBe(true)
})

test("郵便の種類の持ち主の確かめは、ほかのプラグインが足すクエスチョン郵便を通し、送り手と届く順は確かめる。直す・消すのは通さない", () => {
  const owner = (before: unknown, after: unknown) =>
    MAIL_KIND_OWNER.keeps?.(
      { kind: "record", action: { id: ASK }, actor: AI, subject: MAIL.id, before, after } as never,
      readers([], []) as never,
    )
  expect(owner("none", questionMail())).toBe(true)
  expect(owner("none", questionMail({ order: 1 }))).toBe(false)
  expect(owner("none", questionMail({ sender: { participant: "p", workroom: "r2" } }))).toBe(false)
  expect(owner(questionMail(), questionMail({ props: { sheet: "s1", title: "直した" } }))).toBe(false)
})
