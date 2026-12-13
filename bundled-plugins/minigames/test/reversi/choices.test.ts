// 画面が使う決まり: 並べるホスト・変える設定・戻す設定
import { expect, test } from "bun:test"
import type { Game, Player } from "../../reversi"
import {
  endedByOther,
  hostRows,
  hostsFor,
  neededSettings,
  needsCard,
  type PeerLook,
  restorePlan,
  settingsAfterRestore,
  settingsToRestore,
} from "../../reversi/game/choices"

const peer = (o: Partial<PeerLook>): PeerLook => ({
  hostId: "B",
  userLabel: "花子",
  state: "connected",
  workrooms: [
    { name: "b_ai", alive: "alive" },
    { name: "old", alive: "lapsed" },
  ],
  acceptsPluginMessages: true,
  enabledPlugins: ["@umaxyon/minigames"],
  ...o,
})

test.each([
  ["リバーシがあり許可している", {}, "ok"],
  ["許可していない", { acceptsPluginMessages: false }, "not-allowed"],
  ["古い版で分からない", { acceptsPluginMessages: "unknown", enabledPlugins: "unknown" }, "unknown"],
  ["版付きの並び", { enabledPlugins: [{ id: "@umaxyon/minigames" }] }, "ok"],
] as const)("%s ホストは並べる（%j → %s）", (_, o, can) => {
  expect(hostRows([peer(o as Partial<PeerLook>)])[0]?.can).toBe(can)
})

test.each([
  ["リバーシの無い", { enabledPlugins: ["@matomezu/taskboard"] }],
  ["つながっていない", { state: "unreachable" }],
] as const)("%s ホストは並べない", (_, o) => {
  expect(hostRows([peer(o as Partial<PeerLook>)])).toEqual([])
})

test("相手の利用者と AI を並べ、応答の無い AI は印。片方が相手のホストなら、もう片方はこのホストだけ", () => {
  const rows = hostRows([peer({})])
  expect(rows[0]?.players.map(p => [p.name, p.lapsed])).toEqual([
    ["花子", false],
    ["b_ai", false],
    ["old", true],
  ])
  expect(hostsFor(rows, { kind: "user" })).toHaveLength(1)
  expect(hostsFor(rows, { kind: "user", hostId: "B" })).toHaveLength(0)
})

const host = { id: "ph", hostId: "B", requests: "ask-user", rallyLimit: 10, receiverPayloads: "not-accepted" }
const vsHere: [Player, Player] = [{ kind: "user" }, { kind: "ai", workroom: "b_ai", hostId: "B" }]
const aiHere: [Player, Player] = [
  { kind: "ai", workroom: "a_ai" },
  { kind: "user", hostId: "B" },
]

test.each([
  ["このホストの者どうしは変えない", [{ kind: "user" }, { kind: "user" }], host, undefined],
  [
    "このホストの利用者なら許可だけ",
    vsHere,
    host,
    { pairedHost: "ph", from: { receiverPayloads: "not-accepted" }, to: { receiverPayloads: "accepted" } },
  ],
  [
    "このホストの AI なら頼みの受け方とラリーも",
    aiHere,
    host,
    {
      pairedHost: "ph",
      from: { receiverPayloads: "not-accepted", requests: "ask-user", rallyLimit: 10 },
      to: { receiverPayloads: "accepted", requests: "as-user", rallyLimit: 50 },
    },
  ],
  [
    "足りていれば変えない",
    aiHere,
    { ...host, requests: "as-user", rallyLimit: 50, receiverPayloads: "accepted" },
    undefined,
  ],
] as const)("%s", (_, players, h, want) => {
  expect(neededSettings(players as [Player, Player], [h])).toEqual(want as never)
})

test("戻すのは、今の値が変えた値のままの項目だけ", () => {
  const changed = {
    pairedHost: "ph",
    from: { receiverPayloads: "not-accepted", rallyLimit: 10 },
    to: { receiverPayloads: "accepted", rallyLimit: 50 },
  }
  expect(settingsToRestore(changed, { ...host, receiverPayloads: "accepted", rallyLimit: 30 })).toEqual({
    receiverPayloads: "not-accepted",
  })
  expect(settingsToRestore(changed, undefined)).toEqual({})
})

test("戻していない対局があれば、次の対局はそれを戻した後の設定と比べ、戻す役を引き継ぐ", () => {
  const changed = { pairedHost: "ph", from: { receiverPayloads: "not-accepted" }, to: { receiverPayloads: "accepted" } }
  const now = [{ ...host, receiverPayloads: "accepted" }]
  expect(neededSettings(vsHere, now)).toBeUndefined()
  expect(neededSettings(vsHere, settingsAfterRestore(now, [changed]))).toEqual(changed)
})

test.each([
  ["ended", false],
  ["cancelled", false],
  ["no-response", false],
  ["declined", true],
  ["peer-ended", true],
  ["peer-cancelled", true],
  ["busy", true],
  [undefined, false],
] as const)("終わったわけ %s で札を出すか %s", (reason, want) => {
  expect(endedByOther(reason)).toBe(want)
})

const g = (o: Partial<Game>): Game =>
  ({
    id: "g",
    players: vsHere,
    board: ".".repeat(64),
    turn: 1,
    status: "playing",
    moves: [],
    startedAt: "t",
    peer: { hostId: "B" },
    ...o,
  }) as Game

test.each([
  ["止まった", { status: "stopped" }, false, undefined, true],
  ["締め切りを過ぎた", { waitUntil: "x" }, true, undefined, true],
  ["締め切りの前", { waitUntil: "x" }, false, undefined, false],
  ["相手が終えた", { status: "ended", endReason: "peer-ended" }, false, undefined, true],
  ["相手が終えたのをもう見た", { status: "ended", endReason: "peer-ended" }, false, "g", false],
  ["自分で終えた", { status: "ended", endReason: "ended" }, false, undefined, false],
  ["このホストだけの対局", { status: "stopped", peer: undefined }, false, undefined, false],
] as const)("%s対局に札が要るか", (_, o, passed, seen, want) => {
  expect(needsCard(g(o as Partial<Game>), passed, seen)).toBe(want)
})

test("戻し方: 設定が届くまで待ち、同じホストの対局が続けば役を渡し、ほかは変えた値のままの項目を戻す", () => {
  const changed = { pairedHost: "ph", from: { receiverPayloads: "not-accepted" }, to: { receiverPayloads: "accepted" } }
  const ended = g({ id: "a", status: "ended", changed })
  const hosts = [{ ...host, receiverPayloads: "accepted" }]
  expect(restorePlan(g({ changed }), [], hosts)).toBeUndefined()
  expect(restorePlan({ ...ended, restored: true }, [], hosts)).toBeUndefined()
  expect(restorePlan(ended, [], [])).toEqual({ kind: "wait" })
  expect(restorePlan(ended, [ended, g({ id: "b", changed })], hosts)).toEqual({ kind: "hand-over" })
  expect(restorePlan(ended, [ended], hosts)).toEqual({ kind: "restore", back: { receiverPayloads: "not-accepted" } })
})
