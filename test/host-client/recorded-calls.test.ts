// AI の呼び出しの記録を、知らせと読み直しで窓が持つ分に合わせる
import { expect, test } from "bun:test"
import { withCall, withoutCalls, withReadCalls } from "../../web/src/host-client/recorded-calls"
import { RecordedCallFieldsSchema } from "../../web/src/host-client/server-schemas"
import type { RecordedCall } from "../../web/src/store/state"

const call = (seq: number, time = `t${String(seq).padStart(3, "0")}`): RecordedCall =>
  RecordedCallFieldsSchema.parse({ seq, time, tool: "view", outcome: "ok" })

test("知らせの呼び出しを足し、もう持つ物は足さず、上限を超えたら古い物から落とす", () => {
  const one = withCall({}, "r", call(1))
  expect(one).toEqual({ r: [call(1)] })
  expect(withCall(one, "r", call(1))).toBe(one)
  let many = one
  for (let n = 2; n <= 302; n++) many = withCall(many, "r", call(n))
  expect(many.r?.length).toBe(300)
  expect(many.r?.[0]).toEqual(call(3))
})

test("読み直しは、読んだ物と窓が持つ分を時刻の順に合わせ、無くなったレコードの分を消す", () => {
  expect(withReadCalls({ r: [call(2), call(3)] }, { r: [call(1), call(2)] })).toEqual({
    r: [call(1), call(2), call(3)],
  })
  // 起動し直した常駐は、番号を 1 から振る
  expect(withReadCalls({ r: [call(50)] }, { r: [call(1, "t060")] })).toEqual({ r: [call(50), call(1, "t060")] })
  expect(withReadCalls({ r: [call(1)], gone: [call(2)] }, { r: [] })).toEqual({ r: [call(1)] })
  expect(withoutCalls({ r: [call(1)], s: [] }, "r")).toEqual({ s: [] })
})
