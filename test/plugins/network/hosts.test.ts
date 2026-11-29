// ほかのホストの行: 出す名前は常駐が組んだホストエイリアスと行の名前で、様子がまだ無ければペアリングしたときのホスト名と、行は利用者名（無ければホスト名）
import { expect, test } from "bun:test"
import { hostRows, ipOf } from "../../../web/src/plugins/network/hosts"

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
