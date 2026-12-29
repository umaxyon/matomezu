// A game with another host: the table of how an arrived move is handled, and the flow that joins the copies on two hosts by calling run directly (carrying between residents is tested in matomezu)
import { expect, test } from "bun:test"
import {
  GAME,
  GAME_ACCEPT,
  GAME_DECLINE,
  GAME_END,
  GAME_INVITE_RECEIVE,
  GAME_MOVE_RECEIVE,
  GAME_PLACE,
  GAME_RELAY_ACCEPT,
  GAME_RELAY_END,
  GAME_RELAY_MOVE,
  GAME_RESTORED,
  GAME_RESUME,
  GAME_START,
  GAME_UNDELIVERED,
  GAME_WAIT,
  type Game,
  type Player,
  REVERSI_PARTS,
} from "../../reversi"
import { playersSeenFrom, relayDecision } from "../../reversi/game/peer"

let n = 0
const NOW = "2026-11-30T00:00:00.000Z"
const ctxOf = (received?: object, keys?: object, records?: object) =>
  ({ newId: () => `id${++n}`, now: NOW, received, keys, records, actor: { kind: "user" } }) as never
const fromHost = (hostId: string, kind: "user" | "ai" = "user", inReplyTo?: string, envelope = "e") => ({
  envelope,
  from: kind === "user" ? { kind, hostId } : { kind, workroom: "b_ai", hostId },
  inReplyTo,
  plugin: "@umaxyon/minigames",
})
type Sent = {
  id: string
  to: { receiver?: string; on?: string; hostId?: string; workroom?: string }
  args?: Record<string, unknown>
  undelivered?: { receiver: string; on: string }
}
type Ran = { next?: Game | "removed"; payloads?: Sent[]; declined?: string; result?: unknown } | null
// As the resident does, pass the values to write through the record's type
const run = (def: { run: unknown }, now: Game | "none", args: object, ctx = ctxOf()) => {
  const r = (def.run as (n: unknown, a: unknown, c: unknown) => Ran)(now, args, ctx)
  if (r?.next && r.next !== "removed")
    (GAME as unknown as { record: { parse(v: unknown): unknown } }).record.parse(r.next)
  return r
}
const game = (r: Ran) => r?.next as Game

// What goes to the other host is written out in full: a host with another version of the pack reads the same receivers and args
const UNDELIVERED = "@umaxyon/minigames:reversi-undelivered"
const receives = (id: string | undefined) =>
  (REVERSI_PARTS.actions as readonly { id: string; receives?: string }[]).find(a => a.id === id)?.receives

test.each([
  [[], 1, { x: 3, y: 2 }, "advance"],
  [[{ x: 3, y: 2 }], 1, { x: 3, y: 2 }, "already"],
  [[{ x: 3, y: 2 }], 1, { x: 2, y: 3 }, "refuse"],
  [[{ x: 3, y: 2 }], 3, { x: 2, y: 3 }, "refuse"],
  [[{ x: 3, y: 2 }], 0, { x: 3, y: 2 }, "refuse"],
] as const)("for the moves %j, when move %i %j arrives, %s", (moves, k, m, want) => {
  expect(relayDecision(moves, k, m)).toBe(want)
})

test("switch how the players' host is seen (the sender's player gets the sender's id, the receiver's player is omitted)", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "ai", workroom: "b_ai", hostId: "B" }]
  expect(playersSeenFrom(players, "A")).toEqual([
    { kind: "user", hostId: "A" },
    { kind: "ai", workroom: "b_ai" },
  ])
})

// A's user (1P) and B's AI (2P): start on A, B accepts, A puts, B's AI replies, and it reaches A
test("on two hosts, accept and play in turn; sending the same move again is already accepted, and an old move is refused", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "ai", workroom: "b_ai", hostId: "B" }]
  const started = run(GAME_START, "none", { players })
  let a = game(started)
  expect(a.status).toBe("awaiting-peer")
  const invite = started?.payloads?.[0] as Sent
  expect(invite).toEqual({
    id: a.waiting as string,
    to: { receiver: "@umaxyon/minigames:reversi-invite-receive", hostId: "B" },
    args: { game: a.id, players, rules: 1 },
    undelivered: { receiver: UNDELIVERED, on: a.id },
  })

  let b = game(run(GAME_INVITE_RECEIVE, "none", invite.args ?? {}, ctxOf(fromHost("A"), {})))
  expect(b.status).toBe("awaiting-user")
  expect(b.players).toEqual([
    { kind: "user", hostId: "A" },
    { kind: "ai", workroom: "b_ai" },
  ])
  const accepted = run(GAME_ACCEPT, b, {})
  b = game(accepted)
  expect(b.status).toBe("playing")
  const acceptLetter = accepted?.payloads?.[0] as Sent
  expect(acceptLetter).toEqual({
    id: b.acceptSent?.envelope as string,
    to: { receiver: "@umaxyon/minigames:reversi-relay-accept", on: a.id, hostId: "A" },
    args: { game: b.id },
    undelivered: { receiver: UNDELIVERED, on: b.id },
  })
  expect(accepted?.payloads).toHaveLength(1) // 1P is A's user, so nothing is sent to B's AI yet

  a = game(run(GAME_RELAY_ACCEPT, a, acceptLetter.args ?? {}, ctxOf(fromHost("B"))))
  expect(a.status).toBe("playing")
  expect(a.peer?.game).toBe(b.id)

  const placed = run(GAME_PLACE, a, { x: 3, y: 2 })
  a = game(placed)
  const relay = placed?.payloads?.[0] as Sent
  expect(relay).toEqual({
    id: a.relay?.envelope as string,
    to: { receiver: "@umaxyon/minigames:reversi-relay-move", on: b.id, hostId: "B" },
    args: { n: 1, x: 3, y: 2, rules: 1 },
    undelivered: { receiver: UNDELIVERED, on: a.id },
  })
  expect(a.waitUntil).toBeDefined() // it is the other side's turn, so it has a deadline

  const onB = run(GAME_RELAY_MOVE, b, relay.args ?? {}, ctxOf(fromHost("A")))
  b = game(onB)
  expect(b.board).toBe(a.board)
  const letter = onB?.payloads?.[0] as Sent
  expect(letter.to).toMatchObject({ workroom: "b_ai" }) // the letter to B's AI stays inside B
  expect(letter.to.hostId).toBeUndefined()

  expect(run(GAME_RELAY_MOVE, b, relay.args ?? {}, ctxOf(fromHost("A")))?.result).toEqual({ already: true })
  expect(run(GAME_RELAY_MOVE, b, { ...relay.args, x: 0, y: 0 }, ctxOf(fromHost("A")))?.declined).toBeTruthy()
  expect(run(GAME_RELAY_MOVE, b, relay.args ?? {}, ctxOf(fromHost("C")))?.declined).toBeTruthy()

  const replied = run(
    GAME_MOVE_RECEIVE,
    b,
    { x: 2, y: 2 },
    ctxOf({
      envelope: "r",
      from: { kind: "ai", workroom: "b_ai" },
      inReplyTo: b.waiting,
      plugin: "@umaxyon/minigames",
    }),
  )
  b = game(replied)
  const back = replied?.payloads?.find(p => p.to.hostId === "A") as Sent
  expect(back.args?.n).toBe(2)
  a = game(run(GAME_RELAY_MOVE, a, back.args ?? {}, ctxOf(fromHost("B", "ai"))))
  expect(a.board).toBe(b.board)
  expect(a.waitUntil).toBeUndefined() // it is A's user's turn

  for (const sent of [invite, acceptLetter, relay]) {
    expect(receives(sent.to.receiver)).toBe("messages")
    expect(receives(sent.undelivered?.receiver)).toBe("undelivered")
  }

  // Quitting while playing ends the copy on the other host too
  const quit = run(GAME_END, a, {})?.payloads?.[0] as Sent
  expect(quit.to).toEqual({ receiver: "@umaxyon/minigames:reversi-relay-end", on: b.id, hostId: "B" })
  expect(quit.args).toEqual({ reason: "ended" })
  // Without an undelivered result, a host that cannot be reached (such as one no longer paired) would refuse the whole end
  expect(quit.undelivered).toEqual({ receiver: UNDELIVERED, on: a.id })
  const over = game(run(GAME_END, a, {}))
  expect(game(run(GAME_UNDELIVERED, over, { envelope: quit.id, reason: "refused" }))).toEqual(over)
  expect(receives(quit.to.receiver)).toBe("messages")
  expect(game(run(GAME_RELAY_END, b, quit.args ?? {}, ctxOf(fromHost("A"))))).toMatchObject({
    status: "ended",
    endReason: "peer-ended",
  })
})

// A game can start again on the same record, and the other host does a letter of the same id only once
test("each end of the same record is a letter of its own, whether the game was quit or declined", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  const rematchEnd = (ended: Game, copy: string) => {
    const again = game(run(GAME_START, ended, { players }))
    expect(again.id).toBe(ended.id)
    const playing = game(run(GAME_RELAY_ACCEPT, again, { game: copy }, ctxOf(fromHost("B"))))
    return run(GAME_END, playing, {})?.payloads?.[0] as Sent
  }

  const a = game(run(GAME_START, "none", { players }))
  const quit = run(GAME_END, game(run(GAME_RELAY_ACCEPT, a, { game: "b1" }, ctxOf(fromHost("B")))), {})
  const first = quit?.payloads?.[0] as Sent
  const second = rematchEnd(game(quit), "b2")
  expect(second.to.on).toBe("b2")
  expect(second.id).not.toBe(first.id)

  const arrived = game(
    run(
      GAME_INVITE_RECEIVE,
      "none",
      { game: "b3", players: [players[1], players[0]], rules: 1 },
      ctxOf(fromHost("B"), {}),
    ),
  )
  const declined = run(GAME_DECLINE, arrived, {})
  const refusal = declined?.payloads?.[0] as Sent
  expect(rematchEnd(game(declined), "b4").id).not.toBe(refusal.id)
})

test("a game or a move of other rules is refused with the reason the screen tells", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  expect(run(GAME_INVITE_RECEIVE, "none", { game: "g", players, rules: 2 }, ctxOf(fromHost("A"), {}))?.declined).toBe(
    "rules",
  )
  const a = game(run(GAME_START, "none", { players }))
  const playing = game(run(GAME_RELAY_ACCEPT, a, { game: "bg" }, ctxOf(fromHost("B"))))
  expect(run(GAME_RELAY_MOVE, playing, { n: 1, x: 3, y: 2, rules: 2 }, ctxOf(fromHost("B")))?.declined).toBe("rules")
})

test("a host playing a game refuses an arrived game, and a game with 2 players of another host does not start", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  const invite = run(GAME_START, "none", { players })?.payloads?.[0] as Sent
  const busy = { "@umaxyon/minigames:reversi-game": { g1: { status: "playing" } } }
  expect(run(GAME_INVITE_RECEIVE, "none", invite.args ?? {}, ctxOf(fromHost("A"), busy))?.declined).toBe("busy")
  const two: [Player, Player] = [
    { kind: "user", hostId: "B" },
    { kind: "user", hostId: "C" },
  ]
  expect(run(GAME_START, "none", { players: two })?.declined).toBeTruthy()
})

test("refusing or quitting while waiting to accept tells the other side, and if undelivered, the waiting ends", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  const started = run(GAME_START, "none", { players })
  const a = game(started)
  const invite = started?.payloads?.[0] as Sent
  const b = game(
    run(GAME_INVITE_RECEIVE, "none", invite.args ?? {}, ctxOf(fromHost("A", "user", undefined, invite.id), {})),
  )
  const declined = run(GAME_DECLINE, b, {})
  expect(game(declined).status).toBe("ended")
  const end = declined?.payloads?.[0] as Sent
  expect(end.to).toEqual({ receiver: "@umaxyon/minigames:reversi-relay-end", on: a.id, hostId: "A" })
  expect(end.args).toEqual({ reason: "declined" })
  expect(game(run(GAME_RELAY_END, a, end.args ?? {}, ctxOf(fromHost("B")))).endReason).toBe("declined")

  const cancelled = run(GAME_END, a, {})
  expect(game(cancelled).endReason).toBe("cancelled")

  // Quitting while waiting to accept reaches the copy on the other side, which has the id of the invitation
  const cancel = cancelled?.payloads?.[0] as Sent
  expect(cancel.to).toEqual({ receiver: "@umaxyon/minigames:reversi-relay-end", on: b.id, hostId: "B" })
  expect(cancel.args).toEqual({ reason: "cancelled" })
  expect(game(run(GAME_RELAY_END, b, cancel.args ?? {}, ctxOf(fromHost("A"))))).toMatchObject({
    status: "ended",
    endReason: "peer-cancelled",
  })

  // If the cancellation did not reach the other side, its acceptance is refused here, and the other side ends with that undelivered result
  const acc = run(GAME_ACCEPT, b, {})
  const accLetter = acc?.payloads?.[0] as Sent
  expect(run(GAME_RELAY_ACCEPT, game(cancelled), accLetter.args ?? {}, ctxOf(fromHost("B")))?.declined).toBeTruthy()
  expect(game(run(GAME_UNDELIVERED, game(acc), { envelope: accLetter.id, reason: "refused" })).status).toBe("ended")
  expect(game(run(GAME_UNDELIVERED, game(acc), { envelope: accLetter.id, reason: "declined" })).endReason).toBe(
    "peer-cancelled",
  )

  const lost = game(run(GAME_UNDELIVERED, a, { envelope: a.waiting, reason: "not-accepted" }))
  expect(lost.status).toBe("ended")
  expect(lost.endReason).toBe("not-accepted")
})

test("an invitation whose id a game here has already is refused, so it does not replace that game", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  const invite = run(GAME_START, "none", { players })?.payloads?.[0] as Sent
  const had = { "@umaxyon/minigames:reversi-game": { [invite.id]: { status: "ended" } } }
  const from = fromHost("A", "user", undefined, invite.id)
  expect(run(GAME_INVITE_RECEIVE, "none", invite.args ?? {}, ctxOf(from, had))?.declined).toBeTruthy()
})

test.each(["awaiting-peer", "awaiting-user", "playing", "stopped"] as const)(
  "while a game with a paired host is %s, no other game starts, with a paired host or here; once it ends, one does",
  status => {
    const withHost: [Player, Player] = [{ kind: "user" }, { kind: "user", hostId: "B" }]
    const here: [Player, Player] = [{ kind: "user" }, { kind: "user" }]
    const g: Game = { ...game(run(GAME_START, "none", { players: withHost })), status }
    const having = (one: Game) => ctxOf(undefined, undefined, { "@umaxyon/minigames:reversi-game": { [one.id]: one } })
    for (const players of [withHost, here]) {
      expect(run(GAME_START, "none", { players }, having(g))?.declined).toContain("End the game with the paired host")
      expect(run(GAME_START, "none", { players }, having({ ...g, status: "ended" }))?.next).toBeTruthy()
    }
  },
)

// A's AI (1P) puts, B's user has no place to put, and it is A's AI's turn again
test("after a pass, Continue sends the AI on turn its letter again, together with the move to the paired host", () => {
  const g: Game = {
    id: "g",
    players: [
      { kind: "ai", workroom: "a_ai" },
      { kind: "user", hostId: "B" },
    ],
    board: `122.....2${".".repeat(55)}`,
    turn: 1,
    status: "playing",
    waiting: "w",
    moves: [],
    startedAt: NOW,
    peer: { hostId: "B", game: "bg" },
  }
  const reply = { envelope: "r", from: { kind: "ai", workroom: "a_ai" }, inReplyTo: "w", plugin: "@umaxyon/minigames" }
  const moved = run(GAME_MOVE_RECEIVE, g, { x: 3, y: 0 }, ctxOf(reply))
  const [move, letter] = (moved?.payloads ?? []) as [Sent, Sent]
  expect(game(moved).turn).toBe(1)
  for (const lost of [move, letter]) {
    const stopped = game(run(GAME_UNDELIVERED, game(moved), { envelope: lost.id, reason: "no-answer" }))
    expect(stopped.status).toBe("stopped")
    const resumed = run(GAME_RESUME, stopped, {})
    expect(resumed?.payloads?.map(p => p.to.workroom ?? p.to.hostId)).toEqual(["B", "a_ai"])
    expect(game(resumed)).toMatchObject({
      status: "playing",
      relay: { envelope: resumed?.payloads?.[0]?.id },
      waiting: resumed?.payloads?.[1]?.id,
    })
  }
})

test("if the move to the paired host is undelivered, it stops, and Continue sends the same move again. Wait extends by 1 minute", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  let a = game(run(GAME_START, "none", { players }))
  a = game(run(GAME_RELAY_ACCEPT, a, { game: "bg" }, ctxOf(fromHost("B"))))
  const placed = run(GAME_PLACE, a, { x: 3, y: 2 })
  a = game(placed)
  const sent = placed?.payloads?.[0] as Sent
  a = game(run(GAME_UNDELIVERED, a, { envelope: sent.id, reason: "no-answer" }))
  expect(a.status).toBe("stopped")
  const resumed = run(GAME_RESUME, a, {})
  expect(resumed?.payloads).toEqual([{ ...sent, id: game(resumed).relay?.envelope as string }])
  expect(game(resumed).status).toBe("playing")
  const waited = game(run(GAME_WAIT, game(resumed), {}))
  expect(waited.waitUntil).toBe("2026-11-30T00:01:00.000Z")
})

test("changed can be passed only by the user (refused if the AI passes it)", () => {
  const changed = { pairedHost: "ph", from: { receiverPayloads: "not-accepted" }, to: { receiverPayloads: "accepted" } }
  const players = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  const ai = { ...(ctxOf() as object), actor: { kind: "ai", workroom: "w" } } as never
  expect(run(GAME_START, "none", { players, changed }, ai)?.declined).toBeTruthy()
  expect(game(run(GAME_START, "none", { players, changed })).changed).toEqual(changed)
})

test("an ended game whose changed settings are not restored does not start again and keeps the values to restore; once restored, it starts again", () => {
  const changed = { pairedHost: "ph", from: { receiverPayloads: "not-accepted" }, to: { receiverPayloads: "accepted" } }
  const withHost = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  const here = [{ kind: "user" }, { kind: "user" }]
  const ended = game(run(GAME_END, game(run(GAME_START, "none", { players: withHost, changed })), {}))
  expect(ended.changed).toEqual(changed)
  for (const players of [here, withHost]) {
    const again = run(GAME_START, ended, { players })
    expect(again?.next).toBeUndefined()
    expect(again?.declined).toContain("not put back yet")
  }
  const restored = game(run(GAME_RESTORED, ended, {}))
  const again = game(run(GAME_START, restored, { players: here }))
  expect(again.status).toBe("playing")
  expect(again.changed).toBeUndefined()
})
