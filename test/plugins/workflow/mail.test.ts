// ワークフローの送信は確認した版だけ。届いた設定は受信トレイの本文に載せない。
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { performIn } from "../../../web/src/core/perform-world"
import { RECEIVE, SEND, UNDELIVERED } from "../../../web/src/plugins/workflow/mail"
import { COMMON, empty } from "../../../web/src/plugins/workflow/settings"
import { ATTACHMENT, exported, IMPORT, snapshot } from "../../../web/src/plugins/workflow/transfer"
import { worldOf } from "../../../web/src/store/world"
import { ai, world } from "../../project-world"
import { actionCtx, newStore } from "../../support"

test("利用者が確認した設定だけを重複なく送り、宛先や取り込み元を相手に渡さない", () => {
  const x = world()
  const args = { id: x.project, expected: snapshot({ ...empty(x.project), review: "both" }), hosts: ["a", "b", "a"] }
  expect(x.act(ai(x.a), SEND.id, args).ok).toBe(false)
  expect(x.act(USER, SEND.id, { ...args, expected: "stale" }).ok).toBe(false)
  expect(x.act(USER, SEND.id, { ...args, hosts: [] }).ok).toBe(false)
  const sent = x.act(USER, SEND.id, args)
  expect(sent).toMatchObject({
    ok: true,
    payloads: ["a", "b"].map(hostId => ({
      to: { hostId, receiver: RECEIVE.id },
      args: { file: exported({ ...empty(x.project), review: "both" }) },
      undelivered: { receiver: UNDELIVERED.id },
    })),
  })
  expect(sent.payloads).toHaveLength(2)
  expect(
    x.act(USER, IMPORT.id, {
      project: x.project,
      expected: args.expected,
      source: { sender: "alice" },
      mail: "gone",
      keepGit: false,
    }).ok,
  ).toBe(false)
})
test("受信時に AI の送信を拒否し、利用者の指示文は郵便に添えた別のレコードだけに置く", () => {
  const w = worldOf(newStore().state.getState())
  const hostId = "a".repeat(64)
  const file = exported({ ...empty(COMMON), prompts: [{ scene: "join", text: "private" }] })
  const receive = (kind: "user" | "ai") =>
    performIn(
      w,
      RECEIVE.id,
      { file },
      undefined,
      actionCtx({
        lang: "ja",
        actor: { kind: "paired-host", hostId },
        received: {
          envelope: "e",
          from: kind === "user" ? { kind, hostId } : { kind, hostId, workroom: "x" },
          plugin: "@matomezu/workflow",
        },
      }),
    )
  expect(receive("ai").ok).toBe(false)
  const got = receive("user")
  expect(got).toMatchObject({
    ok: true,
    records: [
      { subject: "@matomezu/base:mail", record: { fromHost: hostId } },
      { subject: ATTACHMENT.id, record: { file } },
    ],
  })
  if (got.ok) expect(JSON.stringify(got.records?.[0])).not.toContain("private")
})
