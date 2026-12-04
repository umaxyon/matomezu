// チケット履歴のアクション
import { type z, z as zod } from "zod"
import { byOf, readsBy } from "../by"
import { kit } from "../kit"
import { TICKET } from "../ticket"
import { ticketOf } from "../ticket/actions"
import { HISTORY } from "./history"
import { TOPIC } from "./rows"

// 書ける題: 本文の更新（文を持たない）と、状況・プラン（文が要る）。ほかの題の行はアクションが操作の中で書く
const WRITABLE = [TOPIC.body, TOPIC.status, TOPIC.plan] as const

// 履歴の行を足す（利用者だけ。AI はチケット履歴を書かず読まない）。書いた者は行った者（引数では受けない）
export const TICKET_HISTORY_ADD = kit.defineAction({
  id: "ticket-history-add",
  title: "add ticket history",
  aiDescription:
    "Add a line to the history of the ticket (its id): topic is the id of one of the topics that can be written (body updated, status, plan), text is what to write (needed, except for body updated). The line records who added it and the time. Lines cannot be changed or removed later. The ticket's own time of the last change does not move.",
  userOnly: true,
  target: HISTORY.id,
  reads: (args, actor) => [{ subject: TICKET.id, id: args.ticket }, ...readsBy(actor)],
  args: zod.strictObject({ ticket: zod.string().min(1), topic: zod.string().min(1), text: zod.string() }),
  run: (now, args, ctx) => {
    if (now !== "none") return null
    if (!ticketOf(ctx, args.ticket)) return { declined: "the ticket is not there" }
    if (!(WRITABLE as readonly string[]).includes(args.topic))
      return { declined: "the topic cannot be written: its lines are written by the actions on the ticket" }
    if (args.text.trim() === "" && args.topic !== TOPIC.body) return { declined: "the topic needs a text" }
    const by = byOf(ctx.actor, ctx)
    if (!by) return { declined: "the workroom of the AI is not there" }
    const line: z.output<typeof HISTORY.record> = {
      id: ctx.newId(),
      ticket: args.ticket,
      topic: args.topic,
      text: args.text,
      at: ctx.now,
      by,
    }
    return { next: line, result: { line: line.id } }
  },
})
