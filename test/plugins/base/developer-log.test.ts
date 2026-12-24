// 実行ログの行の計算: プラグインと失敗での絞り込み、行のアクションと対象の文
import { expect, test } from "bun:test"
import {
  ALL_PLUGINS,
  calledText,
  pluginsIn,
  pluginsOfCall,
  shownCalls,
  shownWarnings,
  targetText,
} from "../../../web/src/plugins/base/developer-log/log"
import type { DeveloperLogCall } from "../../../web/src/store/host-state"

const call = (seq: number, more: Partial<DeveloperLogCall>): DeveloperLogCall => ({
  seq,
  time: "2026-12-24T00:00:00.000Z",
  tool: "perform",
  actions: [],
  outcome: "ok",
  ...more,
})
const read = call(1, { tool: "read_book", read: "books/b1" })
const done = call(2, { actions: [{ action: "@a/x:make", on: { page: "p1" } }] })
const stopped = call(3, {
  actions: [{ action: "@a/x:make" }, { action: "@a/y:put", on: { record: "r1" } }],
  outcome: "refused",
  at: 1,
  permission: "@b/z:step",
})
const broken = call(4, { tool: "view", outcome: "failed" })
const all = [read, done, stopped, broken]
const seqs = (calls: readonly DeveloperLogCall[]) => calls.map(c => c.seq)

test("新しい順に並べ、プラグインを選ぶと、そのアクションの呼び出しと、その認可ステップが止めた呼び出しだけを出す", () => {
  expect(seqs(shownCalls(all, ALL_PLUGINS, false))).toEqual([4, 3, 2, 1])
  expect(seqs(shownCalls(all, "@a/x", false))).toEqual([3, 2])
  expect(seqs(shownCalls(all, "@b/z", false))).toEqual([3])
  expect(pluginsIn(all.map(pluginsOfCall))).toEqual(["@a/x", "@a/y", "@b/z"])
})

test("失敗だけにすると、断られた物と失敗した物を出す", () => {
  expect(seqs(shownCalls(all, ALL_PLUGINS, true))).toEqual([4, 3])
})

test("行のアクションは断られた物が先。perform でなければツールの名前", () => {
  expect(calledText(stopped)).toBe("@a/y:put, @a/x:make")
  expect(calledText(read)).toBe("read_book")
  expect(targetText(stopped, { record: "レコード" })).toBe("レコード r1")
  expect(targetText(read, {})).toBe("books/b1")
  expect(targetText(broken, {})).toBe("")
})

test("持ち主の無い warning は、すべてのときだけ出す", () => {
  const warnings = [
    { code: "W001", plugin: "", text: "a" },
    { code: "W002", plugin: "@a/x", text: "b" },
  ]
  expect(shownWarnings(warnings, ALL_PLUGINS)).toHaveLength(2)
  expect(shownWarnings(warnings, "@a/x")).toEqual([warnings[1]!])
  expect(pluginsIn(warnings.map(w => [w.plugin]))).toEqual(["@a/x"])
})
