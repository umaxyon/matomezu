// 答えを待つ郵便の知らせ（参加者リストの封筒）に出す郵便: 吹き出しで答える種類は答えるまで、行き先で答える種類（クエスチョン郵便）は行き先を見るまで
import { expect, test } from "bun:test"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { ANSWER_SHEET, type AnswerSheet } from "../../../web/src/plugins/base/answer-sheet"
import { QUESTION_MAIL } from "../../../web/src/plugins/base/answer-sheet/question-mail"
import { CLOSE_REQUEST, CLOSE_REQUEST_MAIL, type CloseRequest } from "../../../web/src/plugins/base/close-request"
import { awaitingMailsFrom, awaitsUserReadsOf, shownInNotice } from "../../../web/src/plugins/base/mail/awaits"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { MAIL_PROPOSAL } from "../../../web/src/plugins/base/mail/proposal"
import { CORE_CATALOG } from "../../support"

// 吹き出しで答えるボタン（スロット mail-actions のウィジェット）がある種類
const ANSWERS_IN_NOTICE: ReadonlySet<string> = new Set([MAIL_PROPOSAL.id, CLOSE_REQUEST_MAIL.id])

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
  ).filter(x => shownInNotice(x, k => ANSWERS_IN_NOTICE.has(k))).length
}

test.each([
  ["クエスチョン郵便: 答えている途中で、行き先を見ていない", question(false), "answering", 1],
  ["クエスチョン郵便: 答えている途中で、行き先を見た", question(true), "answering", 0],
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
