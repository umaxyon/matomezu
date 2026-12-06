// チケットスクリーンとワークルームの枠のアンサーシート: チケットのワーカーブックに今在るクエスチョンの、取り下げていないシートとアンサー控えを、開いた時点の位置で履歴の行の並びに入れる

import { expect, test } from "bun:test"
import type { AnswerReceipt, AnswerSheet } from "../../../web/src/plugins/base"
import { sheetBubbles, timelineOf } from "../../../web/src/plugins/taskboard/ticket-screen/sheets"
import type { HistoryRow } from "../../../web/src/plugins/taskboard/ticket-screen/view"

const TICKET = "@matomezu/taskboard:ticket"
// シートの id → ワーカーブックの作業のレコードとクエスチョンの名前（base の useSheetQuestions が引く物。ワーカーブックに無い・クエスチョンが無くなったシートは入らない）
const question = (title: string, subject = TICKET, id = "t1") => ({ work: { subject, id }, title })
const sheet = (id: string, state: AnswerSheet["state"], openedAt: string, binder = "q1"): AnswerSheet => ({
  id,
  book: "b1",
  binder,
  pageType: "@matomezu/question:question",
  workroom: "r1",
  state,
  answers: {},
  openedAt,
})
const receipt = (id: string, openedAt: string): AnswerReceipt => ({
  id,
  book: "b1",
  title: "配置の相談",
  workroom: "r1",
  answers: {},
  sent: [],
  pages: [],
  openedAt,
  submittedAt: openedAt,
})

test("取り下げたシート・クエスチョンの引けないシート・チケットでない作業のレコードのシートは出さない。サブミットしたアンサー控えは出す。名前はクエスチョンの名前、チケットはワーカーブックのチケット", () => {
  const sheets = [
    sheet("s2", "withdrawn", "2026-11-30T02:00:00.000Z"),
    sheet("s3", "answering", "2026-11-30T03:00:00.000Z", "gone"),
    sheet("s4", "answering", "2026-11-30T04:00:00.000Z"),
  ]
  const receipts = [receipt("s5", "2026-11-30T05:00:00.000Z")]
  const questions = new Map([
    ["s2", question("取り下げた")],
    ["s4", question("ワークルームの", "@matomezu/base:workroom", "r1")],
    ["s5", question("答えた相談")],
  ])
  expect(sheetBubbles(sheets, receipts, questions).map(b => [b.sheet.id, b.state, b.title, b.ticket])).toEqual([
    ["s5", "submitted", "答えた相談", "t1"],
  ])
  expect(sheetBubbles(sheets, receipts, new Map())).toEqual([])
})

test("シートは、新しい順の行の間に、開いた時点の位置で入る（同じ時点なら行が先）", () => {
  const row = (id: string, at: string): HistoryRow => ({
    id,
    ticket: "t1",
    topic: "t",
    text: "",
    at,
    by: { kind: "user" },
  })
  const rows = [row("r3", "2026-11-30T03:00:00.000Z"), row("r1", "2026-11-30T01:00:00.000Z")]
  const bubbles = sheetBubbles(
    [sheet("s2", "answering", "2026-11-30T02:00:00.000Z"), sheet("s0", "cancelled", "2026-11-30T00:00:00.000Z")],
    [receipt("s1", "2026-11-30T01:00:00.000Z")],
    new Map(["s0", "s1", "s2"].map(id => [id, question("q")])),
  )
  expect(timelineOf(rows, bubbles).map(e => e.id)).toEqual(["r3", "s2", "r1", "s1", "s0"])
})
