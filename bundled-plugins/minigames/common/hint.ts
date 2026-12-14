// Flow common to mines and klondike for asking an AI for a hint: the state the table keeps (the waiting letter, the workroom asked, the reason it did not arrive),
// building the letter to send, the guard on whether to accept a reply, and the table when the letter is undelivered. Reversi's letter (the AI's turn, the paired host) is a separate flow, so it is not included.
import { type Payload, type Undelivered, z } from "matomezu"

export const HINT_STATE = {
  waiting: z.string().min(1).optional(), // id of the letter that asked for a hint (only while waiting for the reply)
  asked: z.string().min(1).optional(), // the workroom that the waiting letter was sent to (replies from other workrooms are refused)
  stopped: z.string().optional(), // the reason the letter that asked for a hint did not arrive
}
type HintState = { status: string; waiting?: string; asked?: string; stopped?: string }

// The part of the arrived letter (ctx.received) that the receiver's run takes, used for the guard
type Arrived = { inReplyTo?: string; from: { kind: string; hostId?: string; workroom?: string } }

// The letter to send: an envelope with the id to the workroom. The reply goes to receive, and if it does not arrive, to undelivered; both act on the table
export function hintLetter(
  on: string,
  id: string,
  workroom: string,
  text: string,
  receivers: { receive: string; undelivered: string },
): Payload {
  return {
    id,
    to: { workroom },
    text,
    replyReceiver: { receiver: receivers.receive, on },
    undelivered: { receiver: receivers.undelivered, on },
  }
}

// The table state after asking (clears the previous hint and the reason it did not arrive)
export const asking = (id: string, workroom: string) => ({ waiting: id, asked: workroom, stopped: undefined })

// Whether to accept a reply: only while playing, only a reply to the waiting letter, and only from the AI of the workroom asked on this host. Returns the replying workroom when accepted, and a refusal when not
export function replyFrom(now: HintState, r: Arrived | undefined): { workroom: string } | { declined: string } {
  if (now.status !== "playing" || !r || r.inReplyTo === undefined || r.inReplyTo !== now.waiting)
    return { declined: "This letter is no longer waiting for a hint." }
  if (
    r.from.kind !== "ai" ||
    r.from.hostId !== undefined ||
    r.from.workroom === undefined ||
    r.from.workroom !== now.asked
  )
    return { declined: "Only the AI that was asked replies." }
  return { workroom: r.from.workroom }
}

// The table when the letter is undelivered: if it is the waiting letter, stop waiting and keep the reason (if it is an old letter, change nothing)
export function afterUndelivered<G extends HintState>(now: G, args: Undelivered): G {
  if (args.envelope !== now.waiting) return now
  return { ...now, waiting: undefined, stopped: args.detail ?? args.reason }
}
