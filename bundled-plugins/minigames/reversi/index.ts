// reversi: コントロールセンターのコンテンツエリアで遊ぶリバーシの追加プラグイン（matomezu のリポジトリの外のプロジェクト）。
// 対局（レコード）が盤・選手・手番を持ち、AI の番になると、その AI に盤の絵と置ける所を送って、返事（レシーバー）で置く。
// 決まりは game/rules.ts の関数で、ここは対局の種類とアクションを定義する。描くのは ui.tsx。engine の入口なので、見た目（React）は読まない
import { type Payload, UNDELIVERED_ARGS, z } from "matomezu"
import { kit } from "../kit"
import {
  after,
  EXTEND_WAIT_MS,
  FIRST_WAIT_MS,
  type Move,
  otherSide,
  playersSeenFrom,
  RULES_VERSION,
  relayDecision,
} from "./game/peer"
import {
  boardText,
  counts,
  initialBoard,
  legalMoves,
  nextTurn,
  place,
  type Side,
  squareName,
  winnerOf,
} from "./game/rules"

// 選手: 利用者か、ワークルームの AI（ワークルームの名前。入っている AI が替わっても、そのワークルームの AI に送る）。
// hostId はほかのホストの者だけが持つ、そのペアリングしたホストの id（このホストの者は省く）。相手のホストは 1 局に 1 つ
const PLAYER = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("user"), hostId: z.string().min(1).optional() }),
  z.strictObject({ kind: z.literal("ai"), workroom: z.string().min(1), hostId: z.string().min(1).optional() }),
])
export type Player = z.infer<typeof PLAYER>

const SIDE = z.union([z.literal(1), z.literal(2)])

const playerName = (p: Player) => {
  const who = p.kind === "user" ? "the user" : `the AI of workroom ${p.workroom}`
  return p.hostId === undefined ? who : `${who} of the paired host ${p.hostId}`
}

// このホストの者か（ほかのホストの者でない）
export const isHere = (p: Player) => p.hostId === undefined

// 対局の様子: 相手のホストの受けを待つ（awaiting-peer）・このホストの利用者の受けを待つ（awaiting-user。相手のホストから届いた対局）・
// 打っている（playing）・届かず止まった（stopped）・終局（over）・やめた（ended）
const STATUS = z.enum(["awaiting-peer", "awaiting-user", "playing", "stopped", "over", "ended"])
export type Status = z.infer<typeof STATUS>
export const isActive = (s: Status) =>
  s === "awaiting-peer" || s === "awaiting-user" || s === "playing" || s === "stopped"

// やめた・終わったわけ（相手のホストとの対局）: 相手が断った・取り消した（受け待ちでやめた）・反応が無くて終えた・相手が終えた・届かなかった（その理由）
const END_REASON = z.string().min(1)

// 対局のために一時的に変えた、ペアリングしたホストの設定（pairedHost はそのレコードの id）。from が元の値、to が変えた値（変えた項目だけ）
const SETTINGS = z.strictObject({
  requests: z.string().min(1).optional(),
  rallyLimit: z.number().int().optional(),
  receiverPayloads: z.string().min(1).optional(),
})
const CHANGED = z.strictObject({ pairedHost: z.string().min(1), from: SETTINGS, to: SETTINGS })
export type Changed = z.infer<typeof CHANGED>

const MOVE = z.strictObject({ x: z.number().int().min(0).max(7), y: z.number().int().min(0).max(7) })

export const GAME = kit.defineSubject({
  id: "reversi-game",
  title: "game",
  aiDescription:
    "A reversi game: players (1P plays first as X, 2P second as O; each is the user or the AI of a workroom, with hostId when it is of a paired host), board (64 characters, row by row from the top left: . empty, 1 for 1P, 2 for 2P), turn (the side to play), status (awaiting-peer while the paired host has not accepted, awaiting-user while the user here has not accepted a game from a paired host, playing, stopped when a letter did not arrive, over, ended), waiting (the id of the letter the AI on turn is to reply to), last (the last move), moves (all moves in order) and peer (the paired host and its copy of the game).",
  record: z.strictObject({
    id: z.string().min(1),
    players: z.tuple([PLAYER, PLAYER]),
    board: z.string().length(64),
    turn: SIDE,
    status: STATUS,
    waiting: z.string().min(1).optional(),
    stopped: z.string().optional(), // 止まった理由（届かなかった結果の reason）
    last: MOVE.optional(),
    moves: z.array(MOVE).default([]),
    startedAt: z.string(),
    // 相手のホスト（hostId）と、そこにある同じ対局のレコードの id（受けるまで分からない）
    peer: z.strictObject({ hostId: z.string().min(1), game: z.string().min(1).optional() }).optional(),
    relay: z
      .strictObject({
        envelope: z.string().min(1),
        n: z.number().int().min(1),
        x: z.number().int(),
        y: z.number().int(),
      })
      .optional(), // 相手のホストへ送った最後の手（続けるで送り直す）
    acceptSent: z.strictObject({ envelope: z.string().min(1) }).optional(), // 受けた事を相手のホストへ送った封筒（届かなければ対局は始まらない）
    waitUntil: z.string().optional(), // 自分の番でない時の締め切り（過ぎたら「待ちますか？」）
    endReason: END_REASON.optional(),
    changed: CHANGED.optional(),
    restored: z.literal(true).optional(), // changed を戻した
  }),
  keys: {
    startedAt: { type: "text", of: g => g.startedAt },
    status: { type: "text", of: g => g.status },
  },
  // AI に見せる 1 行: 選手・様子・枚数（新しく始めた順）
  aiBrief: g => {
    const c = counts(g.board)
    return `${playerName(g.players[0])} (X ${c[1]}) vs ${playerName(g.players[1])} (O ${c[2]}), ${g.status}${g.status === "playing" ? `, ${g.turn === 1 ? "X" : "O"} to play` : ""}`
  },
  aiList: { order: { key: "startedAt", dir: "desc" }, limit: 20 },
})
export type Game = z.infer<typeof GAME.record>

const sideName = (side: Side) => (side === 1 ? "1P (X, first)" : "2P (O, second)")

// その石の選手
export const playerOn = (g: Game, side: Side): Player => (side === 1 ? g.players[0] : g.players[1])

const onTurn = (g: Game): Player => playerOn(g, g.turn)

// 手番の AI への 1 通（英語。盤の絵・置ける所・返し方）。返事は game-move-receive に、届かなければ game-undelivered に
function turnLetter(game: Game, id: string): Payload | null {
  const p = onTurn(game)
  if (p.kind !== "ai" || !isHere(p)) return null
  const moves = legalMoves(game.board, game.turn)
  const c = counts(game.board)
  const other = playerOn(game, otherSide(game.turn))
  const text = [
    `Reversi: it is your turn. You play ${sideName(game.turn)} against ${playerName(other)}.`,
    `Stones: X ${c[1]}, O ${c[2]}.${game.last ? ` Last move: ${squareName(game.last.x, game.last.y)}.` : ""}`,
    "",
    boardText(game.board),
    "",
    `Your legal moves: ${moves.map(m => `${squareName(m.x, m.y)} (x=${m.x}, y=${m.y})`).join(", ")}.`,
    "Choose one and reply with send_message replyTo and args {x, y} (x is the column a-h as 0-7, y is the row 1-8 as 0-7). A move that is not legal is refused with the reason; reply again.",
  ].join("\n")
  return {
    id,
    to: { workroom: p.workroom },
    text,
    replyReceiver: { receiver: GAME_MOVE_RECEIVE_ID, on: game.id },
    undelivered: { receiver: GAME_UNDELIVERED_ID, on: game.id },
  }
}

// 自分の番でない時（手番がこのホストの利用者でない時）の締め切り。打っていなければ持たない
const withDeadline = (g: Game, now: string): Game => {
  const p = onTurn(g)
  const mine = p.kind === "user" && isHere(p)
  return { ...g, waitUntil: g.status === "playing" && !mine ? after(now, FIRST_WAIT_MS) : undefined }
}

// 今の手番がこのホストの AI なら、その AI への 1 通を送り、待つ封筒の id をレコードに持つ（ほかの番なら何も送らない）。締め切りも付け直す
function withTurnLetter(game: Game, newId: () => string, now: string): { next: Game; payloads: Payload[] } {
  const p = onTurn(game)
  const timed = withDeadline(game, now)
  if (game.status !== "playing" || p.kind !== "ai" || !isHere(p))
    return { next: { ...timed, waiting: undefined }, payloads: [] }
  const id = newId()
  const letter = turnLetter(game, id)
  return { next: { ...timed, waiting: id }, payloads: letter ? [letter] : [] }
}

// このホストの者が打った手を、相手のホストの写しへ送る（相手のホストとの対局だけ）。届かなければ game-undelivered に
function relayOf(game: Game, newId: () => string): { next: Game; payloads: Payload[] } {
  if (!game.peer?.game || !game.last) return { next: game, payloads: [] }
  const envelope = newId()
  const n = game.moves.length
  return {
    next: { ...game, relay: { envelope, n, x: game.last.x, y: game.last.y } },
    payloads: [relayMove(game.peer.hostId, game.peer.game, envelope, n, game.last)],
  }
}

const relayMove = (hostId: string, on: string, id: string, n: number, m: Move): Payload => ({
  id,
  to: { receiver: GAME_RELAY_MOVE_ID, on, hostId },
  args: { n, x: m.x, y: m.y, rules: RULES_VERSION },
  undelivered: { receiver: GAME_UNDELIVERED_ID, on: "" },
})

// 届かなかった結果の先は、送った対局（on は送る時に決める）
const relayFrom = (game: Game, p: Payload): Payload =>
  "undelivered" in p && p.undelivered ? { ...p, undelivered: { ...p.undelivered, on: game.id } } : p

// side が (x, y) に置いたあとの対局（置けなければ断る理由の文）
function moved(game: Game, x: number, y: number): Game | string {
  const board = place(game.board, game.turn, x, y)
  if (board === null) {
    const moves = legalMoves(game.board, game.turn).map(m => `${squareName(m.x, m.y)} (x=${m.x}, y=${m.y})`)
    return `${squareName(x, y)} is not a legal move. Legal moves: ${moves.join(", ")}.`
  }
  const turn = nextTurn(board, game.turn)
  const base = {
    ...game,
    board,
    last: { x, y },
    moves: [...game.moves, { x, y }],
    waiting: undefined,
    stopped: undefined,
  }
  return turn === "over"
    ? { ...base, status: "over" as const, waitUntil: undefined }
    : { ...base, status: "playing" as const, turn }
}

// このホストの者が置いたあと: 相手のホストへ手を送り、次がこのホストの AI ならその AI に送る
function afterLocalMove(after: Game, ctx: { newId(): string; now: string }): { next: Game; payloads: Payload[] } {
  const relayed = relayOf(after, () => ctx.newId())
  const { next, payloads } = withTurnLetter(relayed.next, () => ctx.newId(), ctx.now)
  return { next, payloads: [...relayed.payloads.map(p => relayFrom(next, p)), ...payloads] }
}

// 相手のホストへ終わりを送る（相手のホストとの対局で、相手の写しが分かっている時）
const endToPeer = (game: Game, reason: string): Payload[] =>
  game.peer?.game
    ? [
        {
          id: `${game.id}-end`,
          to: { receiver: GAME_RELAY_END_ID, on: game.peer.game, hostId: game.peer.hostId },
          args: { reason },
        },
      ]
    : []

// 利用者が置ける番か（打っている対局で、手番がこのホストの利用者）
export const usersTurn = (g: Game) => g.status === "playing" && onTurn(g).kind === "user" && isHere(onTurn(g))

// 選手のうち相手のホストの者のホスト（いなければ undefined。2 つのホストの者は選べない）
const peerHostOf = (players: readonly [Player, Player]): string | undefined | "two" => {
  const hosts = new Set(players.flatMap(p => (p.hostId === undefined ? [] : [p.hostId])))
  return hosts.size > 1 ? "two" : [...hosts][0]
}

// 対局を始める（on を省けば対局を作る。on の対局なら、その盤を始めの盤に戻して打ち直す）。1P がこのホストの AI なら、その AI に最初の 1 通を送る。
// 相手のホストの者がいれば、相手のホストのリバーシへ対局を送り、受けるのを待つ（changed は、そのために画面が一時的に変えた設定）
// 対局を名指さずに頼んだ、対局のアクションの断り
const NO_GAME = { declined: "Name the game with on.record." }

export const GAME_START = kit.defineAction({
  id: "reversi-start",
  title: "start a game",
  aiDescription:
    "Start a reversi game with the players in args (1P first; each is {kind: user} or {kind: ai, workroom}, with hostId for one of a paired host); on a game, start it again from the first board (a reply to its earlier letter is refused). With a player of a paired host, the game is sent to the reversi of that host and waits until its user accepts. Returns the game's id.",
  target: GAME.id,
  args: z.strictObject({ players: z.tuple([PLAYER, PLAYER]), changed: CHANGED.optional() }),
  run: (now, args, ctx) => {
    // changed は、終わった時に画面が利用者の操作として戻す設定なので、利用者だけが渡せる
    if (args.changed && ctx.actor.kind !== "user") return { declined: "Only the user passes changed." }
    const host = peerHostOf(args.players)
    if (host === "two") return { declined: "Players of two paired hosts cannot play in one game here." }
    if (now !== "none" && now.peer && isActive(now.status))
      return { declined: "End the game with the paired host first." }
    const game: Game = {
      id: now === "none" ? ctx.newId() : now.id,
      players: args.players,
      board: initialBoard(),
      turn: 1,
      status: host ? "awaiting-peer" : "playing",
      moves: [],
      startedAt: ctx.now,
      ...(host ? { peer: { hostId: host } } : {}),
      ...(args.changed ? { changed: args.changed } : {}),
    }
    if (host) {
      const id = ctx.newId()
      const invite: Payload = {
        id,
        to: { receiver: GAME_INVITE_RECEIVE_ID, hostId: host },
        args: { game: game.id, players: args.players, rules: RULES_VERSION },
        undelivered: { receiver: GAME_UNDELIVERED_ID, on: game.id },
      }
      return {
        next: { ...game, waiting: id, waitUntil: after(ctx.now, FIRST_WAIT_MS) },
        result: { game: game.id },
        payloads: [invite],
      }
    }
    const { next, payloads } = withTurnLetter(game, () => ctx.newId(), ctx.now)
    return { next, result: { game: next.id }, payloads }
  },
})

// 相手のホストから届いた対局を作る（受けるのは、このホストの利用者が画面で）。このホストで対局中なら断る
export const GAME_INVITE_RECEIVE = kit.defineAction({
  id: "reversi-invite-receive",
  title: "receive a game from a paired host",
  aiDescription: "A game sent by the reversi of a paired host (only that reversi sends it).",
  target: GAME.id,
  receives: "messages",
  reads: () => [{ subject: GAME_ID, where: [], keysOnly: true as const }],
  args: z.strictObject({ game: z.string().min(1), players: z.tuple([PLAYER, PLAYER]), rules: z.number().int() }),
  run: (now, args, ctx) => {
    if (now !== "none") return { declined: "This receives a new game: leave on out." }
    const from = ctx.received?.from
    if (!from || from.kind === "matomezu" || from.hostId === undefined)
      return { declined: "Only a paired host sends a game." }
    if (args.rules !== RULES_VERSION) return { declined: "rules" }
    const busy = Object.values(ctx.keys?.[GAME_ID] ?? {}).some(k => isActive(k.status as Status))
    if (busy) return { declined: "busy" }
    const game: Game = {
      id: ctx.newId(),
      players: playersSeenFrom(args.players, from.hostId),
      board: initialBoard(),
      turn: 1,
      status: "awaiting-user",
      moves: [],
      startedAt: ctx.now,
      peer: { hostId: from.hostId, game: args.game },
    }
    return { next: game, result: { game: game.id } }
  },
})

// 相手のホストから届いた対局を受ける（このホストの利用者だけ。changed は、そのために画面が一時的に変えた設定）。
// 相手のホストへ受けたことを送り、1P がこのホストの AI なら、その AI に最初の 1 通を送る
export const GAME_ACCEPT = kit.defineAction({
  id: "reversi-accept",
  title: "accept a game",
  aiDescription: "The user accepts a game sent by a paired host (the user only).",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({ changed: CHANGED.optional() }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "awaiting-user" || !now.peer?.game)
      return { declined: "The game is not waiting to be accepted." }
    const accept: Payload = {
      id: ctx.newId(),
      to: { receiver: GAME_RELAY_ACCEPT_ID, on: now.peer.game, hostId: now.peer.hostId },
      args: { game: now.id },
      undelivered: { receiver: GAME_UNDELIVERED_ID, on: now.id },
    }
    const playing: Game = {
      ...now,
      status: "playing",
      acceptSent: { envelope: accept.id as string },
      ...(args.changed ? { changed: args.changed } : {}),
    }
    const { next, payloads } = withTurnLetter(playing, () => ctx.newId(), ctx.now)
    return { next, result: { game: next.id }, payloads: [accept, ...payloads] }
  },
})

// 相手のホストから届いた対局を断る（このホストの利用者だけ）。相手のホストへ断ったことを送る
export const GAME_DECLINE = kit.defineAction({
  id: "reversi-decline",
  title: "decline a game",
  aiDescription: "The user declines a game sent by a paired host (the user only).",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: now => {
    if (now === "none") return NO_GAME
    if (now.status !== "awaiting-user") return { declined: "The game is not waiting to be accepted." }
    return { next: { ...now, status: "ended", endReason: "ended" }, result: {}, payloads: endToPeer(now, "declined") }
  },
})

// 相手のホストの利用者が受けた（相手のホストのリバーシだけが送る）。打ち始め、1P がこのホストの AI なら、その AI に最初の 1 通を送る
export const GAME_RELAY_ACCEPT = kit.defineAction({
  id: "reversi-relay-accept",
  title: "take that a paired host accepted",
  aiDescription: "The paired host accepted the game (only its reversi sends this).",
  target: GAME.id,
  receives: "messages",
  args: z.strictObject({ game: z.string().min(1) }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (
      now.status !== "awaiting-peer" ||
      ctx.received?.from.kind === "matomezu" ||
      ctx.received?.from.hostId !== now.peer?.hostId
    )
      return { declined: "This game is not waiting for that host." }
    const playing: Game = {
      ...now,
      status: "playing",
      waiting: undefined,
      peer: { hostId: now.peer?.hostId ?? "", game: args.game },
    }
    const { next, payloads } = withTurnLetter(playing, () => ctx.newId(), ctx.now)
    return { next, result: {}, payloads }
  },
})

// 相手のホストで打たれた手（相手のホストのリバーシだけが送る）。n は何手目か（1 から）: 次の手なら置き、入れ済みの同じ手なら受け済み、ほかは断る。
// 次がこのホストの AI なら、その AI に 1 通を送る
export const GAME_RELAY_MOVE = kit.defineAction({
  id: "reversi-relay-move",
  title: "take a move from a paired host",
  aiDescription: "A move made on the paired host's copy of the game (only its reversi sends this).",
  target: GAME.id,
  receives: "messages",
  args: z.strictObject({
    n: z.number().int().min(1),
    x: z.number().int().min(0).max(7),
    y: z.number().int().min(0).max(7),
    rules: z.number().int(),
  }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    const from = ctx.received?.from
    if (!from || from.kind === "matomezu" || from.hostId === undefined || from.hostId !== now.peer?.hostId)
      return { declined: "Only the paired host of this game sends its moves." }
    if (args.rules !== RULES_VERSION) return { declined: "rules" }
    if (now.status !== "playing" && now.status !== "stopped") return { declined: "The game is not being played." }
    const decision = relayDecision(now.moves, args.n, args)
    if (decision === "already") return { next: now, result: { already: true } }
    if (decision === "refuse" || isHere(onTurn(now))) return { declined: "That is not the next move of this game." }
    const after = moved({ ...now, status: "playing" }, args.x, args.y)
    if (typeof after === "string") return { declined: after }
    const { next, payloads } = withTurnLetter(after, () => ctx.newId(), ctx.now)
    return { next, result: { already: false }, payloads }
  },
})

// 相手のホストが対局を終えた・断った・取り消した（相手のホストのリバーシだけが送る）
export const GAME_RELAY_END = kit.defineAction({
  id: "reversi-relay-end",
  title: "take that a paired host ended the game",
  aiDescription: "The paired host ended, declined or cancelled the game (only its reversi sends this).",
  target: GAME.id,
  receives: "messages",
  args: z.strictObject({ reason: END_REASON }),
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (ctx.received?.from.kind === "matomezu" || ctx.received?.from.hostId !== now.peer?.hostId)
      return { declined: "Only the paired host of this game ends it." }
    if (!isActive(now.status)) return { next: now, result: {} }
    return {
      next: {
        ...now,
        status: "ended",
        endReason: args.reason === "declined" ? "declined" : "peer-ended",
        waiting: undefined,
        waitUntil: undefined,
      },
      result: {},
    }
  },
})

// 利用者が今の手番の石を置く（手番がこのホストの利用者のときだけ）。相手のホストとの対局なら手を送り、次がこのホストの AI なら、その AI に 1 通を送る
export const GAME_PLACE = kit.defineAction({
  id: "reversi-place",
  title: "place a stone",
  aiDescription: "The user places a stone of the side on turn at {x, y} (the user only, on the user's turn).",
  target: GAME.id,
  userOnly: true,
  args: MOVE,
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    if (!usersTurn(now)) return { declined: "It is not the user's turn in a game being played." }
    const after = moved(now, args.x, args.y)
    if (typeof after === "string") return { declined: after }
    const { next, payloads } = afterLocalMove(after, ctx)
    return { next, result: { game: next.id }, payloads }
  },
})

// AI の返事で、手番の AI の石を置く（待っている 1 通への返事だけ）。相手のホストとの対局なら手を送り、次もこのホストの AI なら、その AI に 1 通を送る
export const GAME_MOVE_RECEIVE = kit.defineAction({
  id: "reversi-move-receive",
  title: "receive a move",
  aiDescription:
    "Your move in a reversi game, as the reply to the letter on your turn: args {x, y} (0-7; x is the column a-h, y is the row 1-8). A move that is not legal is refused with the reason and the legal moves.",
  target: GAME.id,
  receives: "messages",
  args: MOVE,
  run: (now, args, ctx) => {
    if (now === "none") return NO_GAME
    const r = ctx.received
    if (now.status !== "playing" || !r || r.inReplyTo === undefined || r.inReplyTo !== now.waiting)
      return { declined: "This letter is no longer waiting for a move." }
    const p = onTurn(now)
    if (
      p.kind !== "ai" ||
      !isHere(p) ||
      r.from.kind !== "ai" ||
      r.from.hostId !== undefined ||
      r.from.workroom !== p.workroom
    )
      return { declined: "It is not your turn." }
    const after = moved(now, args.x, args.y)
    if (typeof after === "string") return { declined: after }
    const { next, payloads } = afterLocalMove(after, ctx)
    const c = counts(next.board)
    return {
      next,
      result: {
        status: next.status,
        stones: { X: c[1], O: c[2] },
        ...(next.status === "over" ? { winner: winnerOf(next.board) } : {}),
      },
      payloads,
    }
  },
})

// 1 通が届かなかった: 手番の AI への 1 通・相手のホストへの手・受けたことなら対局を止め（止まった理由を残す）、
// 相手のホストへ送った対局なら終える（相手が対局中・許可していない・つながらないなど。理由を残す）
export const GAME_UNDELIVERED = kit.defineAction({
  id: "reversi-undelivered",
  title: "take an undelivered letter",
  aiDescription: "Stops the game when a letter of it did not arrive.",
  target: GAME.id,
  receives: "undelivered",
  args: UNDELIVERED_ARGS,
  run: (now, args) => {
    if (now === "none") return NO_GAME
    if (now.status === "awaiting-peer" && args.envelope === now.waiting)
      return {
        next: {
          ...now,
          status: "ended",
          endReason: args.detail ?? args.reason,
          waiting: undefined,
          waitUntil: undefined,
        },
        result: {},
      }
    if (now.status !== "playing")
      return { declined: "The game is not being played, and the letter is not the one it waits for." }
    // 受けた事が届かなかった（送った側がもう待っていない・つながらない）なら、対局は始まらない
    // 相手が断ったなら、相手が受け待ちをやめていた（peer-cancelled）
    if (args.envelope === now.acceptSent?.envelope) {
      const endReason = args.reason === "declined" ? "peer-cancelled" : (args.detail ?? args.reason)
      return { next: { ...now, status: "ended", endReason, waiting: undefined, waitUntil: undefined }, result: {} }
    }
    if (args.envelope === now.waiting || args.envelope === now.relay?.envelope)
      return {
        next: { ...now, status: "stopped", stopped: args.reason, waiting: undefined, waitUntil: undefined },
        result: {},
      }
    return { declined: "The letter is not one the game waits for." }
  },
})

// 止まった対局を続ける: 相手のホストへの手が届かなかったなら同じ手を送り直し、手番のこのホストの AI への 1 通なら今の盤で送り直す
// （利用者が送り手になり、AI ラリーは数え直しになる）
export const GAME_RESUME = kit.defineAction({
  id: "reversi-resume",
  title: "resume the game",
  aiDescription: "The user resumes a stopped game: the letter that did not arrive is sent again.",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return NO_GAME
    if (now.status !== "stopped") return { declined: "The game is not stopped." }
    const playing: Game = { ...now, status: "playing", stopped: undefined }
    const r = now.relay
    if (r && now.peer?.game && r.n === now.moves.length) {
      const envelope = ctx.newId()
      const again = relayFrom(playing, relayMove(now.peer.hostId, now.peer.game, envelope, r.n, r))
      return {
        next: { ...withDeadline(playing, ctx.now), relay: { ...r, envelope } },
        result: { game: now.id },
        payloads: [again],
      }
    }
    const { next, payloads } = withTurnLetter(playing, () => ctx.newId(), ctx.now)
    return { next, result: { game: next.id }, payloads }
  },
})

// 対局をやめる（待っている返事は古くなる）。相手のホストとの対局なら、相手にも終わりを送る（reason: 反応が無くてやめたなら no-response、受け待ちでやめたなら cancelled）。
// 受け待ちでは相手の写しの id をまだ知らないので送らず、相手が受けた時にこちらのレシーバーが「待っていない」と断り、相手の写しも終わる
export const GAME_END = kit.defineAction({
  id: "reversi-end",
  title: "end the game",
  aiDescription:
    "End the reversi game (a reply to its letter is refused afterwards; the paired host of the game is told too).",
  target: GAME.id,
  args: z.strictObject({ reason: z.enum(["ended", "no-response"]).optional() }),
  run: (now, args) => {
    if (now === "none") return NO_GAME
    const reason = now.status === "awaiting-peer" ? "cancelled" : (args.reason ?? "ended")
    const payloads = isActive(now.status) && now.peer ? endToPeer(now, reason) : []
    return {
      next: {
        ...now,
        status: "ended",
        ...(now.peer ? { endReason: reason } : {}),
        waiting: undefined,
        waitUntil: undefined,
      },
      result: {},
      payloads,
    }
  },
})

// 反応が無い時の「待ちますか？」ではいを押した: 締め切りを 1 分延ばす（利用者だけ）
export const GAME_WAIT = kit.defineAction({
  id: "reversi-wait",
  title: "wait longer",
  aiDescription: "The user waits one more minute for the other side (the user only).",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return NO_GAME
    if (!now.waitUntil || !isActive(now.status)) return { declined: "The game is not waiting." }
    return { next: { ...now, waitUntil: after(ctx.now, EXTEND_WAIT_MS) }, result: {} }
  },
})

// 対局のために一時的に変えた設定を戻した（画面が設定を戻すのと同じ処理で行う。利用者だけ）
export const GAME_RESTORED = kit.defineAction({
  id: "reversi-restored",
  title: "mark the settings restored",
  aiDescription: "Marks that the settings changed for the game were put back (the user's screen does this).",
  target: GAME.id,
  userOnly: true,
  args: z.strictObject({}),
  run: now => {
    if (now === "none") return NO_GAME
    if (!now.changed) return { declined: "The game changed no settings." }
    if (now.restored) return { declined: "The settings are restored already." }
    return { next: { ...now, restored: true as const }, result: {} }
  },
})

// 選手を選んで始めるダイアログ（前の選手を受け取れば、それを選んだ所から）
export const START_DIALOG = kit.defineDialogWith<{ players?: readonly [Player, Player] }>()({
  id: "reversi-start",
  title: "start a game",
})

// 相手のホストから届いた対局を受けるか断るダイアログ（game は届いた対局の id）
export const ACCEPT_DIALOG = kit.defineDialogWith<{ game: string }>()({ id: "reversi-accept", title: "A game came" })

const GAME_ID = kit.name("reversi-game")
const GAME_MOVE_RECEIVE_ID = kit.name("reversi-move-receive")
const GAME_INVITE_RECEIVE_ID = kit.name("reversi-invite-receive")
const GAME_RELAY_ACCEPT_ID = kit.name("reversi-relay-accept")
const GAME_RELAY_MOVE_ID = kit.name("reversi-relay-move")
const GAME_RELAY_END_ID = kit.name("reversi-relay-end")
const GAME_UNDELIVERED_ID = kit.name("reversi-undelivered")

// リバーシの定義（根の index.ts がほかのゲームと合わせて 1 つのプラグインにする）
export const REVERSI_PARTS = {
  subjects: [GAME],
  actions: [
    GAME_START,
    GAME_INVITE_RECEIVE,
    GAME_ACCEPT,
    GAME_DECLINE,
    GAME_RELAY_ACCEPT,
    GAME_RELAY_MOVE,
    GAME_RELAY_END,
    GAME_PLACE,
    GAME_MOVE_RECEIVE,
    GAME_UNDELIVERED,
    GAME_RESUME,
    GAME_END,
    GAME_WAIT,
    GAME_RESTORED,
  ],
  dialogs: [START_DIALOG, ACCEPT_DIALOG],
}

declare module "matomezu/catalog" {
  interface SubjectTable {
    "@umaxyon/minigames:reversi-game": typeof GAME
  }
  interface ActionTable {
    "@umaxyon/minigames:reversi-start": typeof GAME_START
    "@umaxyon/minigames:reversi-place": typeof GAME_PLACE
    "@umaxyon/minigames:reversi-move-receive": typeof GAME_MOVE_RECEIVE
    "@umaxyon/minigames:reversi-undelivered": typeof GAME_UNDELIVERED
    "@umaxyon/minigames:reversi-resume": typeof GAME_RESUME
    "@umaxyon/minigames:reversi-end": typeof GAME_END
    "@umaxyon/minigames:reversi-invite-receive": typeof GAME_INVITE_RECEIVE
    "@umaxyon/minigames:reversi-accept": typeof GAME_ACCEPT
    "@umaxyon/minigames:reversi-decline": typeof GAME_DECLINE
    "@umaxyon/minigames:reversi-relay-accept": typeof GAME_RELAY_ACCEPT
    "@umaxyon/minigames:reversi-relay-move": typeof GAME_RELAY_MOVE
    "@umaxyon/minigames:reversi-relay-end": typeof GAME_RELAY_END
    "@umaxyon/minigames:reversi-wait": typeof GAME_WAIT
    "@umaxyon/minigames:reversi-restored": typeof GAME_RESTORED
  }
  interface DialogTable {
    "@umaxyon/minigames:reversi-start": typeof START_DIALOG
    "@umaxyon/minigames:reversi-accept": typeof ACCEPT_DIALOG
  }
}
