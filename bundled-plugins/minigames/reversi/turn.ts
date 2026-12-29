// Advance the board, and send the letter to the AI whose turn it is

import type { Payload } from "matomezu"
import { after, FIRST_WAIT_MS, otherSide } from "./game/peer"
import { boardText, counts, legalMoves, nextTurn, place, type Side, squareName } from "./game/rules"
import { GAME_MOVE_RECEIVE_ID, GAME_UNDELIVERED_ID } from "./receivers"
import { type Game, isHere, onTurn, playerName, playerOn } from "./record"

const sideName = (side: Side) => (side === 1 ? "1P (X, first)" : "2P (O, second)")

// The letter to the AI whose turn it is (in English; the board picture, the places it can put, how to reply). The reply goes to reversi-move-receive, and if it does not arrive, to reversi-undelivered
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

// The deadline when it is not the turn of a user of this host. None if not playing
export const withDeadline = (g: Game, now: string): Game => {
  const p = onTurn(g)
  const mine = p.kind === "user" && isHere(p)
  return { ...g, waitUntil: g.status === "playing" && !mine ? after(now, FIRST_WAIT_MS) : undefined }
}

// If the current turn is an AI of this host, send that AI a letter and keep the id of the envelope to wait for in the record (send nothing for other turns). The deadline is set again
export function withTurnLetter(game: Game, newId: () => string, now: string): { next: Game; payloads: Payload[] } {
  const p = onTurn(game)
  const timed = withDeadline(game, now)
  if (game.status !== "playing" || p.kind !== "ai" || !isHere(p))
    return { next: { ...timed, waiting: undefined }, payloads: [] }
  const id = newId()
  const letter = turnLetter(game, id)
  return { next: { ...timed, waiting: id }, payloads: letter ? [letter] : [] }
}

// The game after side puts at (x, y) (the reason text of the refusal if it cannot be put)
export function moved(game: Game, x: number, y: number): Game | string {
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
