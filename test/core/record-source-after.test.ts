// 認可ステップの確かめが読む、行った後の読み口（withAfterSource）
import { expect, test } from "bun:test"
import { afterSourceIn, SOURCE, sourceIn, sourceOf, withAfterSource } from "../../web/src/core/record-source"
import { OFF_CATALOG } from "../support"

const ctx = {
  [SOURCE]: sourceOf({ "@x/a:sheet": { s1: { id: "s1", state: "answering" }, s2: { id: "s2", state: "answering" } } }),
}

test("行った後の読み口は、同じ書き込みで変える物を重ね（消す物は無く）、ほかは行う前のまま。行う前の読み口は変えない", () => {
  const after = withAfterSource(OFF_CATALOG, ctx, [
    { subject: "@x/a:sheet", id: "s1", record: { id: "s1", state: "submitted" } },
    { subject: "@x/a:sheet", id: "s2", record: "removed" },
  ])
  expect(afterSourceIn(after)?.byId("@x/a:sheet", "s1")).toEqual({ id: "s1", state: "submitted" })
  expect(afterSourceIn(after)?.byId("@x/a:sheet", "s2")).toBeUndefined()
  expect(sourceIn(after)?.byId("@x/a:sheet", "s1")).toEqual({ id: "s1", state: "answering" })
})

test("変える物が無ければ、行った後の読み口は行う前と同じ", () => {
  const after = withAfterSource(OFF_CATALOG, ctx, [])
  expect(afterSourceIn(after)?.byId("@x/a:sheet", "s1")).toEqual({ id: "s1", state: "answering" })
})
