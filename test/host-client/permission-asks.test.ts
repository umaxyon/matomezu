// 知らせ permission-asks と、許可の問いの中身の読み方
import { expect, test } from "bun:test"
import { PERMISSION_ASKS, PERMISSION_CALL_ANSWER } from "../../web/src/host-client/server-schemas"

test("許可の問いの並びと中身を読む。もう答えを待っていなければ中身は無い", () => {
  const ask = { id: "a", participant: "p", at: "2026-12-23T00:00:00Z" }
  expect(PERMISSION_ASKS.parse([ask])).toEqual([ask])
  const call = { kind: "command" as const, text: "ls", subagent: true }
  expect(PERMISSION_CALL_ANSWER.parse({ ok: true, call }).call).toEqual(call)
  expect(PERMISSION_CALL_ANSWER.parse({ ok: false, reason: "not-pending" }).call).toBeUndefined()
})
