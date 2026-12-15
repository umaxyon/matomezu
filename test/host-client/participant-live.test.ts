// 参加者 1 人の様子（participant-live の知らせの中身）の形: 許可を待っているかは true だけを持つ（無い・偽なら常駐が省く）
import { expect, test } from "bun:test"
import { ParticipantLiveFieldsSchema } from "../../web/src/host-client/server-schemas"

test("許可を待っている様子は true で受け、ほかの値は受けない", () => {
  expect(ParticipantLiveFieldsSchema.parse({ askingPermission: true })).toEqual({ askingPermission: true })
  expect(ParticipantLiveFieldsSchema.parse({})).toEqual({})
  expect(ParticipantLiveFieldsSchema.safeParse({ askingPermission: false }).success).toBe(false)
})
