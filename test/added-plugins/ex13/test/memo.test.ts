// ex13 actions: keep up to the limit per board without deleting memos of other boards. A memo can be marked done only once (index key types are checked in types.ts)
import { expect, test } from "bun:test"
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import EX13 from ".."

test("adding over 100 memos to a board deletes the oldest, memos of other boards stay; a memo can be marked done only once", () => {
  const m = createMatomezu({
    plugins: BUILTIN,
    added: [EX13],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  const { perform } = m.actions
  for (let i = 0; i < 102; i++) expect(perform("ex13:memo-add", { board: "a", text: `t${i}` }).ok).toBe(true)
  perform("ex13:memo-add", { board: "b", text: "x" })
  const all = Object.values(m.state.getState().records["ex13:memo"] ?? {}) as {
    board: string
    order: number
    id: string
  }[]
  const a = all.filter(r => r.board === "a")
  expect(a.length).toBe(100)
  expect(Math.min(...a.map(r => r.order))).toBe(3)
  expect(all.filter(r => r.board === "b").length).toBe(1)
  expect(perform("ex13:memo-done", {}, { record: a[0]!.id }).ok).toBe(true)
  expect(perform("ex13:memo-done", {}, { record: a[0]!.id }).ok).toBe(false)
})
