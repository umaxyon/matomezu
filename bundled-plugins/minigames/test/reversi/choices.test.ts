// Rules the screen uses: the hosts to list, the settings to change, the settings to restore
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
  ["has reversi and allows it", {}, "ok"],
  ["does not allow it", { acceptsPluginMessages: false }, "not-allowed"],
  ["unknown because of an old version", { acceptsPluginMessages: "unknown", enabledPlugins: "unknown" }, "unknown"],
  ["a list with versions", { enabledPlugins: [{ id: "@umaxyon/minigames" }] }, "ok"],
] as const)("a host that %s is listed (%j → %s)", (_, o, can) => {
  expect(hostRows([peer(o as Partial<PeerLook>)])[0]?.can).toBe(can)
})

test.each([
  ["without reversi", { enabledPlugins: ["@matomezu/taskboard"] }],
  ["not connected", { state: "unreachable" }],
] as const)("a host %s is not listed", (_, o) => {
  expect(hostRows([peer(o as Partial<PeerLook>)])).toEqual([])
})

test("list the other side's user and AI, and mark an AI with no response. If one side is the paired host, the other side is only this host", () => {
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
  ["no change between players of this host", [{ kind: "user" }, { kind: "user" }], host, undefined],
  [
    "only the permission for a user of this host",
    vsHere,
    host,
    { pairedHost: "ph", from: { receiverPayloads: "not-accepted" }, to: { receiverPayloads: "accepted" } },
  ],
  [
    "for an AI of this host, also how requests are accepted and the rally",
    aiHere,
    host,
    {
      pairedHost: "ph",
      from: { receiverPayloads: "not-accepted", requests: "ask-user", rallyLimit: 10 },
      to: { receiverPayloads: "accepted", requests: "as-user", rallyLimit: 50 },
    },
  ],
  [
    "no change if already enough",
    aiHere,
    { ...host, requests: "as-user", rallyLimit: 50, receiverPayloads: "accepted" },
    undefined,
  ],
] as const)("%s", (_, players, h, want) => {
  expect(neededSettings(players as [Player, Player], [h])).toEqual(want as never)
})

test("restore only the items whose current value is still the changed value", () => {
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

test("if there is a game not restored, the next game compares with the settings after restoring it and takes over the role of restoring", () => {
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
] as const)("whether to show a card when the ending reason is %s: %s", (reason, want) => {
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
  ["stopped", { status: "stopped" }, false, undefined, true],
  ["deadline passed", { waitUntil: "x" }, true, undefined, true],
  ["before the deadline", { waitUntil: "x" }, false, undefined, false],
  ["ended by the other side", { status: "ended", endReason: "peer-ended" }, false, undefined, true],
  ["ended by the other side, already seen", { status: "ended", endReason: "peer-ended" }, false, "g", false],
  ["ended by oneself", { status: "ended", endReason: "ended" }, false, undefined, false],
  ["a game of this host only", { status: "stopped", peer: undefined }, false, undefined, false],
] as const)("whether a game needs a card: %s", (_, o, passed, seen, want) => {
  expect(needsCard(g(o as Partial<Game>), passed, seen)).toBe(want)
})

test("how to restore: wait until the settings arrive, hand over the role if a game of the same host continues, otherwise restore the items still at the changed value", () => {
  const changed = { pairedHost: "ph", from: { receiverPayloads: "not-accepted" }, to: { receiverPayloads: "accepted" } }
  const ended = g({ id: "a", status: "ended", changed })
  const hosts = [{ ...host, receiverPayloads: "accepted" }]
  expect(restorePlan(g({ changed }), [], hosts)).toBeUndefined()
  expect(restorePlan({ ...ended, restored: true }, [], hosts)).toBeUndefined()
  expect(restorePlan(ended, [], [])).toEqual({ kind: "wait" })
  expect(restorePlan(ended, [ended, g({ id: "b", changed })], hosts)).toEqual({ kind: "hand-over" })
  expect(restorePlan(ended, [ended], hosts)).toEqual({ kind: "restore", back: { receiverPayloads: "not-accepted" } })
})
