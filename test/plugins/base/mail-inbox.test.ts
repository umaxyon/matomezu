// 受信トレイの計算（base/mail/inbox.ts）: タブ（質問・AI・人）ごとの行は新しい順、未読の数はタブごとと、送り手ごとか合計、↑↓は端で止まる、全選択は範囲の郵便だけを全部チェックするか全部外す

import { expect, test } from "bun:test"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import {
  checkAllState,
  checkAllToggled,
  FIRST_SHOWN,
  inboxFrom,
  inboxOf,
  pickMoved,
  unreadInTab,
  unreadOf,
} from "../../../web/src/plugins/base/mail/inbox"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"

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

const box = [mail("a1", "ai", true), mail("u1", "user"), mail("a2", "ai"), mail("a3", "ai")]

test("タブの行は送り手の種類で分け、新しい順。未読の数は送り手ごとか合計", () => {
  expect(inboxOf(box, "ai").map(m => m.id)).toEqual(["a3", "a2", "a1"])
  expect(inboxOf(box, "user").map(m => m.id)).toEqual(["u1"])
  expect([unreadOf(box, "all"), unreadOf(box, "ai"), unreadOf(box, "user")]).toEqual([3, 2, 1])
})

test("クエスチョン郵便は質問のタブだけに入り、AI のタブには出ない。未読の数はタブごと。送り手で数える未読の数では AI からに入る", () => {
  const q = (id: string, seen = false) => mail(id, "ai", seen, "@matomezu/base:question-mail")
  const withQuestions = [...box, q("q1", true), q("q2")]
  expect(inboxOf(withQuestions, "question").map(m => m.id)).toEqual(["q2", "q1"])
  expect(inboxOf(withQuestions, "ai").map(m => m.id)).toEqual(["a3", "a2", "a1"])
  expect(["question", "ai", "user"].map(t => unreadInTab(withQuestions, t as never))).toEqual([1, 2, 1])
  expect(unreadOf(withQuestions, "ai")).toBe(3)
})

test("↑↓: 選んでいなければ下で先頭・上で末尾、端では動かない、行が無ければ選ばない", () => {
  const rows = inboxOf(box, "ai")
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

test("受信トレイの範囲: 最初は 1 つ目の範囲。利用者が選んだ範囲を、行が増えても保つ。行が減って範囲が空になれば最後の範囲", () => {
  expect(inboxFrom(rowsOf(130), NO_STATE, FIRST_SHOWN)).toBe(0)
  expect(inboxFrom(rowsOf(130), NO_STATE, { from: 60, anchor: NO_STATE })).toBe(60)
  expect(inboxFrom(rowsOf(131), NO_STATE, { from: 60, anchor: NO_STATE })).toBe(60)
  expect(inboxFrom(rowsOf(50), NO_STATE, { from: 60, anchor: NO_STATE })).toBe(30)
  expect(inboxFrom(rowsOf(0), NO_STATE, { from: 60, anchor: NO_STATE })).toBe(0)
})

test("受信トレイの範囲: 範囲を選んだあとに外から選ばれた郵便（しおり・行の移動）が範囲の外なら、その郵便を含む範囲。範囲を選んだときに選んでいた郵便なら、範囲を保つ", () => {
  expect(inboxFrom(rowsOf(130), "m75", FIRST_SHOWN)).toBe(60)
  expect(inboxFrom(rowsOf(130), "m29", { from: 0, anchor: NO_STATE })).toBe(0)
  expect(inboxFrom(rowsOf(130), "m30", { from: 0, anchor: NO_STATE })).toBe(30)
  // m3 を選んだまま 3 つ目の範囲へ送った: 範囲を保つ
  expect(inboxFrom(rowsOf(130), "m3", { from: 60, anchor: "m3" })).toBe(60)
  // 今の範囲の中の郵便を選んだ: 範囲を保つ
  expect(inboxFrom(rowsOf(130), "m70", { from: 60, anchor: "m3" })).toBe(60)
  // 消えた郵便を選んでいる: 選んでいないのと同じ
  expect(inboxFrom(rowsOf(130), "gone", { from: 90, anchor: NO_STATE })).toBe(90)
})

test("全選択: 範囲の郵便を全部チェックしていれば全部外し、一部かどれもなければ全部チェックする。範囲の外のチェックはそのまま", () => {
  const page = ["a", "b", "c"]
  expect(checkAllState(page, new Set())).toBe("none")
  expect(checkAllState(page, new Set(["a", "x"]))).toBe("some")
  expect(checkAllState(page, new Set(page))).toBe("all")
  expect(checkAllState([], new Set(["x"]))).toBe("none")
  expect([...checkAllToggled(page, new Set(["a", "x"]))].sort()).toEqual(["a", "b", "c", "x"])
  expect([...checkAllToggled(page, new Set())].sort()).toEqual(["a", "b", "c"])
  expect([...checkAllToggled(page, new Set(["a", "b", "c", "x"]))]).toEqual(["x"])
})
