// リフレッシュを頼むアクション（refresh-ask）: 利用者だけが行え、ワークルームの名前と参加者を送り先にした matomezu ペイロードで、refresh-request を使うよう頼む

import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { REFRESH_ASK } from "../../../web/src/plugins/base/participant/refresh-ask"
import { REFRESH_REQUEST } from "../../../web/src/plugins/base/participant/refresh-request"
import { actionCtx, sequence } from "../../support"
import { afterAction } from "../../world"

type Done = PerformedIn & { result?: { workroom?: string }; payloads?: unknown }

function world() {
  let w: World = { pages: {}, folders: {}, settings: {}, annotations: {}, records: {}, counters: {} }
  const newId = sequence()
  const act = (actor: Actor, action: string, args: unknown, on?: { record: string }) => {
    const done = performIn(
      w,
      action.includes(":") ? action : `@matomezu/base:${action}`,
      args,
      on,
      actionCtx({ lang: "ja", newId, now: "2026-11-28T00:00:00.000Z", actor }),
    ) as Done
    if (done.ok) w = afterAction(w, done)
    return done
  }
  return { act }
}

test("利用者が行うと、ワークルームの名前と参加者を送り先にして、refresh-request を使うよう頼む 1 通を返す", () => {
  const { act } = world()
  const room = act(USER, "workroom-add", { name: "桜", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
  const done = act(USER, REFRESH_ASK.id, { participant: "p1" }, { record: room })
  expect(done.ok).toBe(true)
  expect(done.payloads).toEqual([
    {
      to: { workroom: "桜", participant: "p1" },
      text: expect.stringContaining(REFRESH_REQUEST.id),
      plugin: "@matomezu/base",
    },
  ])
})

test("やり方 compact なら、会話のコンパクトを頼む文（mode compact）。やり方を書かなければ会話のクリア", () => {
  const { act } = world()
  const room = act(USER, "workroom-add", { name: "桜", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
  const text = (args: object) =>
    (act(USER, REFRESH_ASK.id, { participant: "p1", ...args }, { record: room }).payloads as { text: string }[])[0]
      ?.text
  expect(text({ mode: "compact" })).toContain("with mode compact")
  expect(text({})).not.toContain("compact")
  expect(text({ mode: "clear" })).toBe(text({}))
})

test("AI は行えない（利用者だけ）。ワークルームが無ければ行えない", () => {
  const { act } = world()
  const room = act(USER, "workroom-add", { name: "桜", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
  expect(act({ kind: "ai", workroom: { id: room } }, REFRESH_ASK.id, { participant: "p1" }, { record: room }).ok).toBe(
    false,
  )
  expect(act(USER, REFRESH_ASK.id, { participant: "p1" }, { record: "none-such" }).ok).toBe(false)
})
