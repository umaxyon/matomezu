// チケットスクリーンのアンサーシート: ワーカーブックに今在るクエスチョンの、取り下げていないシートだけを、開いた時点の位置で履歴の行の並びに入れる

import { expect, test } from "bun:test"
import { NO_BOOK } from "../../../web/src/plugin-api"
import type { AnswerReceipt, AnswerSheet } from "../../../web/src/plugins/base"
import { sheetBubbles, timelineOf } from "../../../web/src/plugins/taskboard/ticket-screen/sheets"
import type { HistoryRow } from "../../../web/src/plugins/taskboard/ticket-screen/view"
import { SLIDE, testBinder, testBook, testPage } from "../../lineup"

const book = testBook("b1", "T-1", [testBinder("q1", "配置の相談", SLIDE, testPage(SLIDE, "p1"))])
const sheet = (id: string, state: AnswerSheet["state"], openedAt: string, binder = "q1"): AnswerSheet => ({
  id,
  book: "b1",
  binder,
  workroom: "r1",
  state,
  answers: {},
  openedAt,
})
const receipt = (id: string, openedAt: string): AnswerReceipt => ({
  id,
  book: "b1",
  binder: "q1",
  title: "配置の相談",
  workroom: "r1",
  answers: {},
  sent: [],
  openedAt,
  submittedAt: openedAt,
})

test("取り下げたシートと、ブックに無いクエスチョンのシートは出さない。サブミットしたアンサー控えは出す。名前はクエスチョンの名前", () => {
  const sheets = [
    sheet("s2", "withdrawn", "2026-11-30T02:00:00.000Z"),
    sheet("s3", "answering", "2026-11-30T03:00:00.000Z", "gone"),
  ]
  const receipts = [receipt("s1", "2026-11-30T01:00:00.000Z")]
  expect(sheetBubbles(sheets, receipts, book).map(b => [b.sheet.id, b.state, b.title])).toEqual([
    ["s1", "submitted", "配置の相談"],
  ])
  expect(sheetBubbles(sheets, receipts, NO_BOOK)).toEqual([])
})

test("シートは、新しい順の行の間に、開いた時点の位置で入る（同じ時点なら行が先）", () => {
  const row = (id: string, at: string): HistoryRow => ({ id, topic: "t", text: "", at, by: { kind: "user" } })
  const rows = [row("r3", "2026-11-30T03:00:00.000Z"), row("r1", "2026-11-30T01:00:00.000Z")]
  const bubbles = sheetBubbles(
    [sheet("s2", "answering", "2026-11-30T02:00:00.000Z"), sheet("s0", "cancelled", "2026-11-30T00:00:00.000Z")],
    [receipt("s1", "2026-11-30T01:00:00.000Z")],
    book,
  )
  expect(timelineOf(rows, bubbles).map(e => e.id)).toEqual(["r3", "s2", "r1", "s1", "s0"])
})
