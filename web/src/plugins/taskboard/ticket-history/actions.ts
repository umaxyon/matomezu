// チケット履歴のアクション
import { type z, z as zod } from "zod"
import { idRef, NO_RECORD } from "../../../plugin-api"
import { byOf, readsBy } from "../by"
import { kit } from "../kit"
import { TICKET } from "../ticket"
import { ticketOf } from "../ticket/actions"
import { HISTORY } from "./history"
import { TOPIC } from "./rows"

// 本文の更新の行を足す（利用者だけ。チケットスクリーンが本文を直し終えたときに書く。AI はチケット履歴を書かず読まない）。書いた者は行った者（引数では受けない）。
// ほかの題の行は、チケットのアクションが操作の中で書く
export const TICKET_BODY_UPDATED = kit.defineAction({
  id: "ticket-body-updated",
  title: "record a ticket body update",
  aiDescription:
    "Add a line to the history of the ticket (its id) telling that its body was updated. The line records who added it and the time. Lines cannot be changed or removed later. The ticket's own time of the last change does not move.",
  userOnly: true,
  target: HISTORY.id,
  reads: (args, actor) => [{ subject: TICKET.id, id: args.ticket }, ...readsBy(actor)],
  args: zod.strictObject({ ticket: idRef(zod.string().min(1)) }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this adds a new line to the history: leave on out" }
    if (ticketOf(ctx, args.ticket) === NO_RECORD) return { declined: "the ticket is not there" }
    const by = byOf(ctx.actor, ctx)
    if (!by) return { declined: "the workroom of the AI is not there" }
    const line: z.output<typeof HISTORY.record> = {
      id: ctx.newId(),
      ticket: args.ticket,
      topic: TOPIC.body,
      text: "",
      at: ctx.now,
      by,
    }
    return { next: line, result: { line: line.id } }
  },
})
