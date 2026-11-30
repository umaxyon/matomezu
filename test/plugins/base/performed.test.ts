// アクションの答えの結果を使う助け（plugins/base/utils/performed.ts）: 画面で決まったなら今、常駐へ送ったなら常駐の答えで呼ぶ
import { expect, test } from "bun:test"
import { whenAnswered } from "../../../web/src/plugins/base/utils/performed"
import { SENT_TO_HOST } from "../../../web/src/store/actions"

test("画面で行えた・断られた答えは、その場で answered に渡す", () => {
  const got: unknown[] = []
  whenAnswered({ ok: true, result: 1 }, s => got.push(s))
  whenAnswered({ ok: false, reason: "taken" }, s => got.push(s))
  expect(got).toEqual([
    { ok: true, result: 1 },
    { ok: false, reason: "taken" },
  ])
})

test("常駐へ送った答えは、その場では呼ばず、常駐が行えた・断ったときに渡す", async () => {
  const got: unknown[] = []
  let answer = (_: { ok: true; result: number } | { ok: false; reason: string }) => {}
  const confirmed = new Promise<{ ok: true; result: number } | { ok: false; reason: string }>(r => {
    answer = r
  })
  whenAnswered<number>({ ok: true, result: SENT_TO_HOST, confirmed }, s => got.push(s))
  expect(got).toEqual([])
  answer({ ok: false, reason: "taken" })
  await confirmed
  expect(got).toEqual([{ ok: false, reason: "taken" }])
})
