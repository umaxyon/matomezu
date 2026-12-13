// ヒントを頼む流れの共通の所: 返事を受けてよいかの守りと、届かなかった時の卓（ゲームごとの所は各ゲームのテスト）
import { expect, test } from "bun:test"
import { afterUndelivered, asking, hintLetter, replyFrom } from "../../common/hint"

const playing: { status: string; waiting?: string; asked?: string; stopped?: string } = {
  status: "playing",
  ...asking("env-1", "sub5_work"),
}
const ai = (workroom: string, inReplyTo?: string, hostId?: string) => ({
  inReplyTo,
  from: { kind: "ai", workroom, hostId },
})

test("返事は、遊んでいる間に、待っている 1 通への、頼んだこのホストのワークルームの AI からだけ受ける", () => {
  expect(replyFrom(playing, ai("sub5_work", "env-1"))).toEqual({ workroom: "sub5_work" })
  expect(replyFrom(playing, ai("sub5_work", "old"))).toHaveProperty("declined")
  expect(replyFrom(playing, ai("sub5_work"))).toHaveProperty("declined")
  expect(replyFrom(playing, undefined)).toHaveProperty("declined")
  expect(replyFrom(playing, ai("sub6_work", "env-1"))).toHaveProperty("declined")
  expect(replyFrom(playing, ai("sub5_work", "env-1", "other-host"))).toHaveProperty("declined")
  expect(replyFrom(playing, { inReplyTo: "env-1", from: { kind: "user" } })).toHaveProperty("declined")
  expect(replyFrom({ ...playing, status: "won" }, ai("sub5_work", "env-1"))).toHaveProperty("declined")
})

test("届かなかったのが待っている 1 通なら待つのをやめて理由を残し、古い 1 通なら卓を変えない", () => {
  const lost = afterUndelivered(playing, { envelope: "env-1", reason: "no-ai", detail: "no AI in sub5_work" })
  expect(lost.waiting).toBeUndefined()
  expect(lost.stopped).toBe("no AI in sub5_work")
  expect(afterUndelivered(playing, { envelope: "env-1", reason: "no-ai" }).stopped).toBe("no-ai")
  expect(afterUndelivered(playing, { envelope: "old", reason: "no-ai" })).toBe(playing)
})

test("頼む 1 通は、返事と届かなかった結果をどちらも卓へ返す", () => {
  const letter = hintLetter("g1", "env-1", "sub5_work", "board", { receive: "r", undelivered: "u" })
  expect(letter).toEqual({
    id: "env-1",
    to: { workroom: "sub5_work" },
    text: "board",
    replyReceiver: { receiver: "r", on: "g1" },
    undelivered: { receiver: "u", on: "g1" },
  })
})
