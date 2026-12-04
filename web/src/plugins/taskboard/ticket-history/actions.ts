// チケット履歴のアクション
import { type z, z as zod } from "zod"
import { enumValuesOf } from "../../../plugin-api"
import { byOf, readsBy } from "../by"
import { kit } from "../kit"
import { TICKET } from "../ticket"
import { ticketOf } from "../ticket/actions"
import { HISTORY, HISTORY_TOPIC, TOPIC_COMPLETE, type TopicData } from "./history"

// 履歴の行を足す（利用者だけ。AI はチケット履歴を書かず読まない）。書いた者は行った者（引数では受けない）。題は、列挙 history-topic の値の id
export const TICKET_HISTORY_ADD = kit.defineAction({
  id: "ticket-history-add",
  title: "add ticket history",
  aiDescription:
    "Add a line to the history of the ticket (its id): topic is the id of a value of the enum history-topic, text is what to write (needed, except for a topic whose data says textless). The line records who added it and the time. Lines cannot be changed or removed later. The ticket's own time of the last change does not move.",
  userOnly: true,
  target: HISTORY.id,
  reads: (args, actor) => [{ subject: TICKET.id, id: args.ticket }, ...readsBy(actor)],
  args: zod.strictObject({ ticket: zod.string().min(1), topic: zod.string().min(1), text: zod.string() }),
  run: (now, args, ctx) => {
    if (now !== "none") return null
    if (!ticketOf(ctx, args.ticket)) return { declined: "the ticket is not there" }
    const topic = enumValuesOf(ctx.catalog, HISTORY_TOPIC.id).find(v => v.id === args.topic)
    if (!topic) return { declined: "the topic is not a value of history-topic" }
    if (topic.id === TOPIC_COMPLETE.id)
      return { declined: "the completion line is written by ticket-complete: complete the ticket with it" }
    if (args.text.trim() === "" && !(topic.data as TopicData).textless) return { declined: "the topic needs a text" }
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
