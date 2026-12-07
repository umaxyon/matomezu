// 答えを待つ郵便の知らせ（参加者リストの封筒）に出す物: 答えを待つ郵便は答えるまで（行き先を見ても出す）。郵便が消えても、答えている途中のシートは出す
import { expect, test } from "bun:test"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { ANSWER_SHEET, type AnswerSheet } from "../../../web/src/plugins/base/answer-sheet"
import { QUESTION_MAIL } from "../../../web/src/plugins/base/answer-sheet/question-mail"
import { CLOSE_REQUEST, CLOSE_REQUEST_MAIL, type CloseRequest } from "../../../web/src/plugins/base/close-request"
import {
  awaitingMailsFrom,
  awaitingWithoutMailFrom,
  awaitsUserReadsOf,
} from "../../../web/src/plugins/base/mail/awaits"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { MAIL_PROPOSAL } from "../../../web/src/plugins/base/mail/proposal"
import { CORE_CATALOG } from "../../support"

const sheet = (state: AnswerSheet["state"]): AnswerSheet => ({
  id: "s1",
  book: "b1",
  binder: "q",
  pageType: "@matomezu/question:question",
  workroom: "w1",
  state,
  answers: {},
  openedAt: "2026-12-01T00:00:00.000Z",
})
const request: CloseRequest = {
  id: "r1",
  workroom: "w1",
  mail: "m1",
  work: { subject: "@matomezu/taskboard:ticket", id: "t1" },
  state: "asking",
  openedAt: "2026-12-01T00:00:00.000Z",
}

const mail = (kind: string, props: unknown, visited: boolean): Mail => ({
  id: "m1",
  mail: kind,
  from: "w1",
  senderKind: "ai",
  sender: { participant: "p", workroom: "w1", bird: "inko" },
  sentAt: "2026-12-01T00:00:00.000Z",
  order: 1,
  to: { book: "b1" },
  ...(visited ? { visitedAt: "2026-12-01T00:01:00.000Z" } : {}),
  props,
})
const question = (visited: boolean) => mail(QUESTION_MAIL.id, { sheet: "s1", title: "問い" }, visited)
const seen = (m: Mail): Mail => ({ ...m, seenAt: "2026-12-01T00:02:00.000Z" })

// s はシートの状態（gone はシートが無い: サブミットしてアンサー控えになった）
const noticed = (m: Mail, s: AnswerSheet["state"] | "gone") => {
  const records = { [ANSWER_SHEET.id]: s === "gone" ? {} : { s1: sheet(s) }, [CLOSE_REQUEST.id]: { r1: request } }
  return awaitingMailsFrom(
    CORE_CATALOG,
    readerOf(CORE_CATALOG, sourceOf(records), awaitsUserReadsOf(CORE_CATALOG)),
    [m],
    "w1",
  ).length
}

test.each([
  ["クエスチョン郵便: 答えている途中で、行き先を見ていない", question(false), "answering", 1],
  ["クエスチョン郵便: 答えている途中で、行き先を見た", question(true), "answering", 1],
  ["クエスチョン郵便: 郵便箱で見たが、行き先を見ていない", seen(question(false)), "answering", 1],
  ["クエスチョン郵便: サブミットした（シートが無い）", question(false), "gone", 0],
  [
    "クローズリクエスト郵便: 尋ねている途中で、行き先を見た",
    mail(CLOSE_REQUEST_MAIL.id, { request: "r1", title: "t", body: "" }, true),
    "answering",
    1,
  ],
  [
    "変更提案郵便: 反映していないで、行き先を見た",
    mail(
      MAIL_PROPOSAL.id,
      { title: "t", body: "", book: "b1", changes: [{ action: "x", args: {} }], snapshot: {} },
      true,
    ),
    "answering",
    1,
  ],
] as const)("%s", (_, m, s, count) => {
  expect(noticed(m, s)).toBe(count)
})

// 郵便箱 mailbox のときの、ワークルーム workroom の郵便の無い答え待ち（シート s1 の状態は state）
const withoutMail = (mailbox: readonly Mail[], state: AnswerSheet["state"], workroom = "w1") =>
  awaitingWithoutMailFrom(
    CORE_CATALOG,
    readerOf(CORE_CATALOG, sourceOf({ [ANSWER_SHEET.id]: { s1: sheet(state) } }), awaitsUserReadsOf(CORE_CATALOG)),
    mailbox,
    workroom,
  )

test("クエスチョン郵便が消えても、答えている途中のシートは、問うたワークルームの答え待ちに出て、バインダを開く", () => {
  expect(withoutMail([], "answering")).toEqual([{ id: "s1", workroom: "w1", book: "b1", binder: "q" }])
  expect(withoutMail([], "answering", "w2")).toEqual([])
})

test("クエスチョン郵便が在るシート・答え終えたシートは、郵便の無い答え待ちに出ない", () => {
  expect(withoutMail([question(false)], "answering")).toEqual([])
  expect(withoutMail([], "cancelled")).toEqual([])
})
