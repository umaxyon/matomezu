// ほかのホストの行: 出す名前は常駐が組んだホストエイリアスと行の名前で、様子がまだ無ければペアリングしたときのホスト名と、行は利用者名（無ければホスト名）
import { expect, test } from "bun:test"
import { hostRows, ipOf, notConnected, staleIds } from "../../../web/src/plugins/network/hosts"

const record = (id: string, hostId: string, name: string, userName: string) => ({
  id,
  hostId,
  nameAtPairing: name,
  userNameAtPairing: userName,
  addr: "",
  pairedAt: "2026-11-23T00:00:00.000Z",
  lastConnectedAt: "2026-11-23T00:00:00.000Z",
  requests: "ask-user" as const,
  listed: "listed" as const,
  rallyLimit: 15,
  receiverPayloads: "not-accepted" as const,
})

test("出す名前は常駐が組んだ物を使い、様子が無ければペアリングしたときのホスト名と、行は利用者名", () => {
  const rows = hostRows(
    [
      record("p1", "c41e".repeat(16), "old", "bob"),
      record("p2", "9b20".repeat(16), "mac", ""),
      record("p3", "7f3a".repeat(16), "desk", "alice"),
    ],
    [{ hostId: "c41e".repeat(16), label: "alice@desk C41E", userLabel: "alice C41E" }],
  )
  expect(rows.map(r => [r.label, r.userLabel])).toEqual([
    ["alice@desk C41E", "alice C41E"],
    ["mac", "mac"],
    ["desk", "alice"],
  ])
})

test("番地:ポートから番地だけを取る（IPv6 の角括弧も外す）", () => {
  expect([ipOf("192.168.11.20:7240"), ipOf("[fe80::1]:7240")]).toEqual(["192.168.11.20", "fe80::1"])
})

test("片付けの候補はつながっていない行で、前もって選ぶのは最後につながってから 7 日より経った物", () => {
  const at = (id: string, lastConnectedAt: string) => ({
    ...record(id, id.repeat(64).slice(0, 64), "box", id),
    lastConnectedAt,
  })
  const rows = hostRows(
    [at("a", "2026-11-20T00:00:00.000Z"), at("b", "2026-11-25T00:00:00.000Z"), at("c", "2026-11-01T00:00:00.000Z")],
    [{ hostId: "c".repeat(64), label: "c@box", userLabel: "c", state: "connected" }],
  )
  const loose = notConnected(rows)
  expect(loose.map(r => r.record.id)).toEqual(["a", "b"])
  expect(staleIds(loose, Date.parse("2026-11-29T00:00:00.000Z"))).toEqual(["a"])
})
