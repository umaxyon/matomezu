// 窓から常駐に知らせる、利用者が直している物: ページかブックの物・レコード・レコードのアノテーションを分けてまとめる
import { expect, test } from "bun:test"
import { editLocksOf, recordLocksOf, recordNoteLocksOf } from "../../web/src/host-client/server-view"
import { newStore } from "../support"

test("レコードのアノテーションの編集ロックは recordNoteLocks にだけ入り、同じレコードの物はまとめる", () => {
  const store = newStore()
  const setEditLock = store.setEditLock as (k: string, l: unknown) => void
  setEditLock("a", { within: "p1", ids: ["c1"] })
  setEditLock("b", { subject: "s", ids: ["r1"] })
  setEditLock("c", { subject: "s", record: "r2", ids: ["n1"] })
  setEditLock("d", { subject: "s", record: "r2", ids: ["n1", "n2"] })
  const state = store.state.getState()
  expect(editLocksOf(state)).toEqual({ p1: ["c1"] })
  expect(recordLocksOf(state)).toEqual({ s: ["r1"] })
  expect(recordNoteLocksOf(state)).toEqual({ s: { r2: ["n1", "n2"] } })
})
