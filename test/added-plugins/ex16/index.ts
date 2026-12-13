// ex16: added plugin that sends a matomezu payload and receives it with a receiver (used by the host's tests). The tally (record) returns what to send as the args are,
// adds the received count, and records the received one (sender, envelope id, what to reply to). It sends the `next` of the received args onward as is
import { definePlugin, type Payload, UNDELIVERED_ARGS, z } from "matomezu"
import { kit } from "./kit"

export const TALLY = kit.defineSubject({
  id: "tally",
  title: "tally",
  aiDescription: "A tally: a count, and the log of what it received.",
  record: z.strictObject({ id: z.string().min(1), count: z.number().int(), log: z.array(z.string()) }),
})

const fresh = (id: string) => ({ id, count: 0, log: [] as string[] })

// Send the `payloads` of the args as they are (if `on` is omitted, create a tally and send)
export const TALLY_SEND = kit.defineAction({
  id: "tally-send",
  title: "send from tally",
  aiDescription:
    "Send the payloads in args from the tally named by on.record (or a new tally without on). Returns the tally's id.",
  target: TALLY.id,
  args: z.strictObject({ payloads: z.array(z.unknown()) }),
  run: (now, args, ctx) => {
    const next = now === "none" ? fresh(ctx.newId()) : now
    return { next, result: { tally: next.id }, payloads: args.payloads as Payload[] }
  },
})

// Add the received count n, record the received one, and send `next` (refuse if n is negative)
export const TALLY_RECEIVE = kit.defineAction({
  id: "tally-receive",
  title: "receive into tally",
  aiDescription:
    "Receives a number n into the tally and sends next on (a negative n is refused). Returns the tally's id and count.",
  target: TALLY.id,
  receives: "messages",
  args: z.strictObject({ n: z.number().int(), next: z.array(z.unknown()).optional() }),
  run: (now, args, ctx) => {
    if (args.n < 0) return { declined: "a negative n" }
    const was = now === "none" ? fresh(ctx.newId()) : now
    const r = ctx.received
    const on = r && r.from.kind !== "matomezu" && r.from.hostId ? `@${r.from.hostId}` : ""
    const line = `${r?.from.kind}:${r?.from.kind === "ai" ? r.from.workroom : ""}:${r?.envelope}:${r?.inReplyTo ?? ""}${on}`
    const next = { ...was, count: was.count + args.n, log: [...was.log, line] }
    return { next, result: { tally: next.id, count: next.count }, payloads: (args.next ?? []) as Payload[] }
  },
})

// Record an undelivered result
export const TALLY_UNDELIVERED = kit.defineAction({
  id: "tally-undelivered",
  title: "tally undelivered",
  aiDescription: "Takes an undelivered result into the tally's log.",
  target: TALLY.id,
  receives: "undelivered",
  args: UNDELIVERED_ARGS,
  run: (now, args) =>
    now === "none"
      ? { declined: "name the tally to log with on.record" }
      : { next: { ...now, log: [...now.log, `undelivered:${args.envelope}:${args.reason}`] }, result: {} },
})

export const EX16 = definePlugin(
  kit.plugin({ subjects: [TALLY], actions: [TALLY_SEND, TALLY_RECEIVE, TALLY_UNDELIVERED] }),
)

export default EX16

declare module "matomezu/catalog" {
  interface SubjectTable {
    "ex16:tally": typeof TALLY
  }
  interface ActionTable {
    "ex16:tally-send": typeof TALLY_SEND
    "ex16:tally-receive": typeof TALLY_RECEIVE
    "ex16:tally-undelivered": typeof TALLY_UNDELIVERED
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
