// ほかのホストとの対局: 届いた手の扱いの表と、2 つのホストの写しを run を直に呼んでつなぐ流れ（常駐どうしが運ぶ所は matomezu のテスト）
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
  GAME_RESUME,
  GAME_START,
  GAME_UNDELIVERED,
  GAME_WAIT,
  type Game,
  type Player,
} from "../../reversi"
import { playersSeenFrom, RULES_VERSION, relayDecision } from "../../reversi/game/peer"

let n = 0
const NOW = "2026-11-30T00:00:00.000Z"
const ctxOf = (received?: object, keys?: object) =>
  ({ newId: () => `id${++n}`, now: NOW, received, keys, actor: { kind: "user" } }) as never
const fromHost = (hostId: string, kind: "user" | "ai" = "user", inReplyTo?: string) => ({
  envelope: "e",
  from: kind === "user" ? { kind, hostId } : { kind, workroom: "b_ai", hostId },
  inReplyTo,
  plugin: "@umaxyon/minigames",
})
type Sent = {
  id: string
  to: { receiver?: string; on?: string; hostId?: string; workroom?: string }
  args?: Record<string, unknown>
}
type Ran = { next?: Game | "removed"; payloads?: Sent[]; declined?: string; result?: unknown } | null
// 常駐と同じく、書く値はレコードの型に通す
const run = (def: { run: unknown }, now: Game | "none", args: object, ctx = ctxOf()) => {
  const r = (def.run as (n: unknown, a: unknown, c: unknown) => Ran)(now, args, ctx)
  if (r?.next && r.next !== "removed")
    (GAME as unknown as { record: { parse(v: unknown): unknown } }).record.parse(r.next)
  return r
}
const game = (r: Ran) => r?.next as Game

test.each([
  [[], 1, { x: 3, y: 2 }, "advance"],
  [[{ x: 3, y: 2 }], 1, { x: 3, y: 2 }, "already"],
  [[{ x: 3, y: 2 }], 1, { x: 2, y: 3 }, "refuse"],
  [[{ x: 3, y: 2 }], 3, { x: 2, y: 3 }, "refuse"],
  [[{ x: 3, y: 2 }], 0, { x: 3, y: 2 }, "refuse"],
] as const)("手の並び %j に %i 手目 %j が届くと %s", (moves, k, m, want) => {
  expect(relayDecision(moves, k, m)).toBe(want)
})

test("選手のホストの見方を付け替える（送り手の者に送り手の id、受け手の者は省く）", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "ai", workroom: "b_ai", hostId: "B" }]
  expect(playersSeenFrom(players, "A")).toEqual([
    { kind: "user", hostId: "A" },
    { kind: "ai", workroom: "b_ai" },
  ])
})

// A の利用者（1P）と B の AI（2P）: A で始め、B が受け、A が置き、B の AI が返し、A に届く
test("2 つのホストで、受けて打ち合い、同じ手の送り直しは受け済み、古い手は断る", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "ai", workroom: "b_ai", hostId: "B" }]
  const started = run(GAME_START, "none", { players })
  let a = game(started)
  expect(a.status).toBe("awaiting-peer")
  const invite = started?.payloads?.[0] as Sent
  expect(invite.to).toMatchObject({ hostId: "B" })
  expect(invite.args?.rules).toBe(RULES_VERSION)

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
  expect(acceptLetter.to).toMatchObject({ on: a.id, hostId: "A" })
  expect(accepted?.payloads).toHaveLength(1) // 1P は A の利用者なので、B の AI にはまだ送らない

  a = game(run(GAME_RELAY_ACCEPT, a, acceptLetter.args ?? {}, ctxOf(fromHost("B"))))
  expect(a.status).toBe("playing")
  expect(a.peer?.game).toBe(b.id)

  const placed = run(GAME_PLACE, a, { x: 3, y: 2 })
  a = game(placed)
  const relay = placed?.payloads?.[0] as Sent
  expect(relay.to).toMatchObject({ on: b.id, hostId: "B" })
  expect(a.waitUntil).toBeDefined() // 相手の番なので締め切りを持つ

  const onB = run(GAME_RELAY_MOVE, b, relay.args ?? {}, ctxOf(fromHost("A")))
  b = game(onB)
  expect(b.board).toBe(a.board)
  const letter = onB?.payloads?.[0] as Sent
  expect(letter.to).toMatchObject({ workroom: "b_ai" }) // B の AI への 1 通は B の中へ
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
  expect(a.waitUntil).toBeUndefined() // A の利用者の番
})

test("対局中のホストは届いた対局を断り、別のホストの者が 2 人いる対局は始めない", () => {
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

test("断る・受け待ちでやめると相手に知らせ、届かなければ受け待ちは終わる", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  const started = run(GAME_START, "none", { players })
  const a = game(started)
  const invite = started?.payloads?.[0] as Sent
  const b = game(run(GAME_INVITE_RECEIVE, "none", invite.args ?? {}, ctxOf(fromHost("A"), {})))
  const declined = run(GAME_DECLINE, b, {})
  expect(game(declined).status).toBe("ended")
  const end = declined?.payloads?.[0] as Sent
  expect(end.to).toMatchObject({ on: a.id, hostId: "A" })
  expect(game(run(GAME_RELAY_END, a, end.args ?? {}, ctxOf(fromHost("B")))).endReason).toBe("declined")

  const cancelled = run(GAME_END, a, {})
  expect(game(cancelled).endReason).toBe("cancelled")

  // 受け待ちでやめると、相手の写しの id を知らないので何も送らず、相手が受けた事は断る。相手はその届かなかった結果で終える
  expect(cancelled?.payloads).toEqual([])
  const acc = run(GAME_ACCEPT, b, {})
  const accLetter = acc?.payloads?.[0] as Sent
  expect(run(GAME_RELAY_ACCEPT, game(cancelled), accLetter.args ?? {}, ctxOf(fromHost("B")))?.declined).toBeTruthy()
  expect(game(run(GAME_UNDELIVERED, game(acc), { envelope: accLetter.id, reason: "refused" })).status).toBe("ended")

  const lost = game(run(GAME_UNDELIVERED, a, { envelope: a.waiting, reason: "not-accepted" }))
  expect(lost.status).toBe("ended")
  expect(lost.endReason).toBe("not-accepted")
})

test("相手のホストへの手が届かなければ止まり、続けるで同じ手を送り直す。待つは 1 分延ばす", () => {
  const players: [Player, Player] = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  let a = game(run(GAME_START, "none", { players }))
  a = game(run(GAME_RELAY_ACCEPT, a, { game: "bg" }, ctxOf(fromHost("B"))))
  const placed = run(GAME_PLACE, a, { x: 3, y: 2 })
  a = game(placed)
  const sent = placed?.payloads?.[0] as Sent
  a = game(run(GAME_UNDELIVERED, a, { envelope: sent.id, reason: "no-answer" }))
  expect(a.status).toBe("stopped")
  const resumed = run(GAME_RESUME, a, {})
  expect(resumed?.payloads?.[0]?.args).toEqual(sent.args)
  expect(game(resumed).status).toBe("playing")
  const waited = game(run(GAME_WAIT, game(resumed), {}))
  expect(waited.waitUntil).toBe("2026-11-30T00:01:00.000Z")
})

test("changed は利用者だけが渡せる（AI が渡すと断る）", () => {
  const changed = { pairedHost: "ph", from: { receiverPayloads: "not-accepted" }, to: { receiverPayloads: "accepted" } }
  const players = [{ kind: "user" }, { kind: "user", hostId: "B" }]
  const ai = { ...(ctxOf() as object), actor: { kind: "ai", workroom: "w" } } as never
  expect(run(GAME_START, "none", { players, changed }, ai)?.declined).toBeTruthy()
  expect(game(run(GAME_START, "none", { players, changed })).changed).toEqual(changed)
})
