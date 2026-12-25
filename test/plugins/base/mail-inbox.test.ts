// 受信トレイの計算（base/mail/inbox.ts）: 受信トレイの区分（質問・AI・人と、ほかのプラグインが足した物）ごとの行は新しい順。種類が名乗った区分が無ければ送り手の区分に入り warning、未読の数はタブごとと、送り手ごとか合計、↑↓は端で止まる、全選択は範囲の郵便だけを全部チェックするか全部外す

import { expect, test } from "bun:test"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import type { EnumValueDef } from "../../../web/src/core/def/enum"
import type { MailDef } from "../../../web/src/core/def/mail"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import { warningText } from "../../../web/src/core/warnings"
import { INBOX_QUESTION } from "../../../web/src/plugins/base/answer-sheet"
import { awaitingMailsFrom, inboxRowsOf } from "../../../web/src/plugins/base/mail/awaits"
import {
  checkAllState,
  checkAllToggled,
  checkedOnRows,
  inboxFrom,
  inboxFromShowing,
  inboxOf,
  pickMoved,
  shownBefore,
  shownRevealing,
  shownSection,
  unreadInSection,
  unreadOf,
} from "../../../web/src/plugins/base/mail/inbox"
import {
  INBOX_AI,
  INBOX_SECTION,
  INBOX_SECTION_CHECK,
  INBOX_USER,
  inboxSectionsOf,
} from "../../../web/src/plugins/base/mail/inbox-section"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { CORE_CATALOG } from "../../support"

const AI = INBOX_AI.id
const USER = INBOX_USER.id

const mail = (id: string, senderKind: Mail["senderKind"], seen = false, kind = "@matomezu/base:letter"): Mail => ({
  id,
  mail: kind,
  from: "a",
  sentAt: "t",
  props: {},
  order: 1,
  senderKind,
  ...(seen ? { seenAt: "t" } : {}),
})

const waitsNone = () => false

const box = [mail("a1", "ai", true), mail("u1", "user"), mail("a2", "ai"), mail("a3", "ai")]

test("区分を名乗らない種類の郵便は送り手の区分に入り、新しい順。未読の数は送り手ごとか合計", () => {
  expect(inboxOf(CORE_CATALOG, box, AI, waitsNone).map(m => m.id)).toEqual(["a3", "a2", "a1"])
  expect(inboxOf(CORE_CATALOG, box, USER, waitsNone).map(m => m.id)).toEqual(["u1"])
  expect([unreadOf(box, "all"), unreadOf(box, "ai"), unreadOf(box, "user")]).toEqual([3, 2, 1])
})

test("区分は機能台帳に入った順（質問・AI・人）。クエスチョン郵便は名乗った質問の区分だけに入り、AI の区分には出ない。未読の数は区分ごと。送り手で数える未読の数では AI からに入る", () => {
  expect(inboxSectionsOf(CORE_CATALOG)).toEqual([INBOX_QUESTION.id, AI, USER])
  const q = (id: string, seen = false) => mail(id, "ai", seen, "@matomezu/base:question-mail")
  const withQuestions = [...box, q("q1", true), q("q2")]
  expect(inboxOf(CORE_CATALOG, withQuestions, INBOX_QUESTION.id, waitsNone).map(m => m.id)).toEqual(["q2", "q1"])
  expect(inboxOf(CORE_CATALOG, withQuestions, AI, waitsNone).map(m => m.id)).toEqual(["a3", "a2", "a1"])
  expect(inboxSectionsOf(CORE_CATALOG).map(t => unreadInSection(CORE_CATALOG, withQuestions, t))).toEqual([1, 2, 1])
  expect(unreadOf(withQuestions, "ai")).toBe(3)
})

test("答えを待つ郵便を上に並べる区分（質問）では、答えを待つ郵便を上、ほかを下に分け、それぞれの中は新しい順。名乗らない区分（AI）は新しい順のまま", () => {
  const q = (id: string) => mail(id, "ai", false, "@matomezu/base:question-mail")
  const mailbox = [q("q1"), mail("a1", "ai"), q("q2"), q("q3"), q("q4"), mail("a2", "ai")]
  const waiting = new Set(["q1", "q3", "a1"])
  const awaits = (m: Mail) => waiting.has(m.id)
  expect(inboxOf(CORE_CATALOG, mailbox, INBOX_QUESTION.id, awaits).map(m => m.id)).toEqual(["q3", "q1", "q4", "q2"])
  expect(inboxOf(CORE_CATALOG, mailbox, AI, awaits).map(m => m.id)).toEqual(["a2", "a1"])
})

// 組み込みの機能台帳に、ほかのプラグイン @x/z の区分 sections と郵便の種類 mails を足した物
const withParts = (sections: readonly EnumValueDef[], mails: readonly MailDef[]): CoreCatalog => ({
  ...CORE_CATALOG,
  enumValues: new Map([...CORE_CATALOG.enumValues, ...sections.map(v => [v.id, v] as const)]),
  mails: new Map([...CORE_CATALOG.mails, ...mails.map(d => [d.id, d] as const)]),
})
const section = (id: string, of: string = INBOX_SECTION.id) =>
  ({ id, enum: of, title: INBOX_QUESTION.title, aiDescription: "s", data: {} }) as EnumValueDef
const kindNaming = (id: string, inboxSection: string) =>
  ({ id, title: "Mail", aiDescription: "k", props: {}, inboxSection }) as unknown as MailDef

test("まだ答えていない郵便（unansweredByUser）は、答えを待つ郵便と並べて上に来るが、送った AI を待たせない（awaitingMailsFrom に入らない）", () => {
  const kind = (id: string, def: Partial<MailDef>) =>
    ({ ...kindNaming(id, INBOX_QUESTION.id), ...def }) as unknown as MailDef
  const catalog = withParts(
    [],
    [kind("@x/z:waits", { awaitsUser: () => true }), kind("@x/z:unanswered", { unansweredByUser: m => m.id !== "u2" })],
  )
  const from = (m: Mail): Mail => ({ ...m, sender: { workroom: "w" } }) as Mail
  const mailbox = [
    from(mail("w1", "ai", false, "@x/z:waits")),
    from(mail("u1", "ai", false, "@x/z:unanswered")),
    from(mail("u2", "ai", false, "@x/z:unanswered")),
    from(mail("q1", "ai", false, "@matomezu/base:question-mail")),
  ]
  const read = { record: () => "none", find: () => [] }
  expect(inboxRowsOf(catalog, read, mailbox, INBOX_QUESTION.id).map(m => m.id)).toEqual(["u1", "w1", "q1", "u2"])
  expect(awaitingMailsFrom(catalog, read, mailbox, "w").map(m => m.id)).toEqual(["w1"])
})

test("ほかのプラグインが足した区分は、組み込みの区分の後ろに並び、それを名乗った種類の郵便だけが入る", () => {
  const catalog = withParts([section("@x/z:alerts")], [kindNaming("@x/z:alert", "@x/z:alerts")])
  expect(inboxSectionsOf(catalog)).toEqual([INBOX_QUESTION.id, AI, USER, "@x/z:alerts"])
  const withAlerts = [...box, mail("x1", "ai", false, "@x/z:alert")]
  expect(inboxOf(catalog, withAlerts, "@x/z:alerts", waitsNone).map(m => m.id)).toEqual(["x1"])
  expect(inboxOf(catalog, withAlerts, AI, waitsNone).map(m => m.id)).toEqual(["a3", "a2", "a1"])
  expect(INBOX_SECTION_CHECK(catalog)).toEqual([])
})

test("種類が名乗った区分が機能台帳に無い（ほかの列挙の値も）なら warning にし、その郵便は送り手の区分に入る。タブの区分が無ければ AI の区分を見せる", () => {
  const catalog = withParts(
    [section("@x/z:other", "@x/z:another-enum")],
    [kindNaming("@x/z:gone", "@x/z:nothing"), kindNaming("@x/z:wrong", "@x/z:other")],
  )
  const odd = [mail("g1", "user", false, "@x/z:gone"), mail("w1", "ai", false, "@x/z:wrong")]
  expect(inboxOf(catalog, odd, USER, waitsNone).map(m => m.id)).toEqual(["g1"])
  expect(inboxOf(catalog, odd, AI, waitsNone).map(m => m.id)).toEqual(["w1"])
  expect(INBOX_SECTION_CHECK(catalog).map(w => ("plugin" in w ? warningText(w) : w))).toEqual([
    "W036 @x/z: mail @x/z:gone: inboxSection names @x/z:nothing, which is not an inbox section in the catalog (its mail goes in the section of its sender)",
    "W036 @x/z: mail @x/z:wrong: inboxSection names @x/z:other, which is not an inbox section in the catalog (its mail goes in the section of its sender)",
  ])
  expect(shownSection(catalog, "@x/z:nothing")).toBe(AI)
  expect(shownSection(catalog, USER)).toBe(USER)
})

test("↑↓: 選んでいなければ下で先頭・上で末尾、端では動かない、行が無ければ選ばない", () => {
  const rows = inboxOf(CORE_CATALOG, box, AI, waitsNone)
  expect(pickMoved(rows, NO_STATE, "down")).toBe("a3")
  expect(pickMoved(rows, NO_STATE, "up")).toBe("a1")
  expect(pickMoved(rows, "a3", "down")).toBe("a2")
  expect(pickMoved(rows, "a3", "up")).toBe("a3")
  expect(pickMoved(rows, "a1", "down")).toBe("a1")
  expect(pickMoved([], NO_STATE, "down")).toBe(NO_STATE)
  // 並びに無い郵便（ほかのタブ・消えた物）は、選んでいないのと同じ
  expect(pickMoved(rows, "u1", "down")).toBe("a3")
})

const rowsOf = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}` }))

test("受信トレイの範囲: 出している範囲を、行が増えても保つ。行が減って範囲が空になれば最後の範囲", () => {
  expect(inboxFrom(130, 0)).toBe(0)
  expect(inboxFrom(130, 60)).toBe(60)
  expect(inboxFrom(131, 60)).toBe(60)
  expect(inboxFrom(50, 60)).toBe(30)
  expect(inboxFrom(0, 60)).toBe(0)
})

test("受信トレイの範囲: 見せる郵便（しおり・行の移動で選んだ物）が範囲の外なら、その郵便を含む範囲に移す。範囲の中か、並びに無ければ、範囲を保つ", () => {
  expect(inboxFromShowing(rowsOf(130), "m75", 0)).toBe(60)
  expect(inboxFromShowing(rowsOf(130), "m29", 0)).toBe(0)
  expect(inboxFromShowing(rowsOf(130), "m30", 0)).toBe(30)
  expect(inboxFromShowing(rowsOf(130), "m3", 60)).toBe(0)
  expect(inboxFromShowing(rowsOf(130), "m70", 60)).toBe(60)
  expect(inboxFromShowing(rowsOf(130), "gone", 90)).toBe(90)
})

test("受信トレイの範囲: 郵便を見せるために移した範囲は、見せる前の範囲に戻せる。そのあとほかの範囲に移していれば戻さない", () => {
  const revealed = shownRevealing(rowsOf(130), "m3", { from: 60 })
  expect(revealed.from).toBe(0)
  expect(shownBefore("m3", revealed)).toEqual({ from: 60 })
  expect(shownBefore("m3", { from: 90 })).toEqual({ from: 90 })
  expect(shownBefore("m3", shownRevealing(rowsOf(130), "m70", revealed)).from).toBe(60)
})

test("全選択: 範囲の郵便を全部チェックしていれば全部外し、一部かどれもなければ全部チェックする", () => {
  const page = ["a", "b", "c"]
  expect(checkAllState(page, new Set())).toBe("none")
  expect(checkAllState(page, new Set(["a", "x"]))).toBe("some")
  expect(checkAllState(page, new Set(page))).toBe("all")
  expect(checkAllState([], new Set(["x"]))).toBe("none")
  expect([...checkAllToggled(page, new Set(["a"]))].sort()).toEqual(["a", "b", "c"])
  expect([...checkAllToggled(page, new Set())].sort()).toEqual(["a", "b", "c"])
  expect([...checkAllToggled(page, new Set(page))]).toEqual([])
})

test("チェックは、出している行の郵便の分だけ残し、ほかは外す。外す物が無ければ同じ物を返す", () => {
  const rows = rowsOf(3)
  expect([...checkedOnRows(rows, new Set(["m1", "m5"]))]).toEqual(["m1"])
  expect([...checkedOnRows([], new Set(["m1"]))]).toEqual([])
  const all = new Set(["m0", "m2"])
  expect(checkedOnRows(rows, all)).toBe(all)
})

test("送り手 matomezu の郵便（待ち催促）は AI の区分に入り、未読の数では AI からに入る", () => {
  const withNudge = [...box, mail("m1", "matomezu", false, "@matomezu/base:wait-nudge")]
  expect(inboxOf(CORE_CATALOG, withNudge, AI, waitsNone).map(m => m.id)).toEqual(["m1", "a3", "a2", "a1"])
  expect([unreadOf(withNudge, "all"), unreadOf(withNudge, "ai"), unreadOf(withNudge, "user")]).toEqual([4, 3, 1])
})
