// ex16 (sends a matomezu payload and receives it with a receiver): checks that sending creates a tally, a receiver cannot be performed directly and only runs from a delivered one (the chain the host runs is in Go's receiver_test.go)
import { expect, test } from "bun:test"
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import EX16 from ".."

const make = () =>
  createMatomezu({
    plugins: BUILTIN,
    added: [EX16],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })

test("sending creates a tally", () => {
  const instance = make()
  const payloads = [{ to: { receiver: "ex16:tally-receive" }, id: "e1", args: { n: 1 } }]
  const sent = instance.actions.perform("ex16:tally-send", { payloads })
  const tally = sent.ok ? (sent.result as { tally: string }).tally : ""
  expect(instance.state.getState().records["ex16:tally"]?.[tally]).toEqual({ id: tally, count: 0, log: [] })
})

test("performing a receiver directly is refused", () => {
  const { perform } = make().actions
  expect(perform("ex16:tally-receive", { n: 1 })).toMatchObject({ ok: false, reason: "refused" })
  expect(perform("ex16:tally-undelivered", { envelope: "e1", reason: "refused" })).toMatchObject({ ok: false })
})

test("if the named receiver has no mark, the whole send action is refused", () => {
  const { perform } = make().actions
  const wrong = [{ to: { receiver: "ex16:tally-send" }, id: "e1", args: {} }]
  expect(perform("ex16:tally-send", { payloads: wrong })).toMatchObject({ ok: false, reason: "refused" })
})
