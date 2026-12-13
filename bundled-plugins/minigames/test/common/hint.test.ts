// The common part of the hint flow: the guard on whether to accept a reply, and the table when undelivered (each game's part is in each game's test)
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

test("accept a reply only while playing, only to the waiting letter, and only from the AI of the workroom asked on this host", () => {
  expect(replyFrom(playing, ai("sub5_work", "env-1"))).toEqual({ workroom: "sub5_work" })
  expect(replyFrom(playing, ai("sub5_work", "old"))).toHaveProperty("declined")
  expect(replyFrom(playing, ai("sub5_work"))).toHaveProperty("declined")
  expect(replyFrom(playing, undefined)).toHaveProperty("declined")
  expect(replyFrom(playing, ai("sub6_work", "env-1"))).toHaveProperty("declined")
  expect(replyFrom(playing, ai("sub5_work", "env-1", "other-host"))).toHaveProperty("declined")
  expect(replyFrom(playing, { inReplyTo: "env-1", from: { kind: "user" } })).toHaveProperty("declined")
  expect(replyFrom({ ...playing, status: "won" }, ai("sub5_work", "env-1"))).toHaveProperty("declined")
})

test("if the undelivered letter is the waiting letter, stop waiting and keep the reason; if it is an old letter, do not change the table", () => {
  const lost = afterUndelivered(playing, { envelope: "env-1", reason: "no-ai", detail: "no AI in sub5_work" })
  expect(lost.waiting).toBeUndefined()
  expect(lost.stopped).toBe("no AI in sub5_work")
  expect(afterUndelivered(playing, { envelope: "env-1", reason: "no-ai" }).stopped).toBe("no-ai")
  expect(afterUndelivered(playing, { envelope: "old", reason: "no-ai" })).toBe(playing)
})

test("the letter to send returns both the reply and the undelivered result to the table", () => {
  const letter = hintLetter("g1", "env-1", "sub5_work", "board", { receive: "r", undelivered: "u" })
  expect(letter).toEqual({
    id: "env-1",
    to: { workroom: "sub5_work" },
    text: "board",
    replyReceiver: { receiver: "r", on: "g1" },
    undelivered: { receiver: "u", on: "g1" },
  })
})
