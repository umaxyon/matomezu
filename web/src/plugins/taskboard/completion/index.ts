// チケットの完了: チケットを完了のレーン（プロジェクトの doneLane）へ移し、担当を外し、チケット履歴に完了の行（外した担当を持つ）を足す。
// この 3 つと、このチケットを指すカレントワークを none にするのを 1 つのアクション（1 トランザクション）で行い、途中の状態を作らない（担当が外れるので、そのチケットは誰のカレントチケットでもなくなる）。
// 完了かどうかは、チケットのレーンが完了のレーンかで決まる（完了のレーンへ入れる道はこのアクションだけで、ほかの書き手は断る）。
// 完了したチケットはリリースノートの未記入（releaseNote pending）になる（管理者のワークルームに知らせが届く。release-notes/follow.ts）。
// 管理者のワークルームの AI には、担当のワークルームの今の作業が替わった知らせ（base の作業が替わったときのフォローステップ）が届く
import { z as zod } from "zod"
import { type ActionContext, isUser, NO_RECORD } from "../../../plugin-api"
import { MAIL, mailAdded, mailNumbered, okayedToClose, READS_OKAYED_CLOSE_REQUESTS, readsMailSender } from "../../base"
import { type By, byOf, readsBy } from "../by"
import { kit } from "../kit"
import { inDoneLane } from "../project"
import { projectOf } from "../project/actions"
import { TICKET } from "../ticket"
import { ticketLabel } from "../ticket/label"
import { HISTORY, TOPIC } from "../ticket-history"
import { COMPLETED_REPORT_MAX, TICKET_COMPLETED_MAIL } from "./completed-mail"

const CLOSE_REQUEST = "@matomezu/base:close-request"

export { TICKET_COMPLETED_MAIL }

export const TICKET_COMPLETE = kit.defineAction({
  id: "ticket-complete",
  title: "complete ticket",
  aiDescription:
    "Complete the ticket named by on.record when its work is done (for example when its commits are merged and no work is left): it moves to the done lane of its project, its assignees are released (so it is nobody's current ticket any more, and the workrooms working on it have no current ticket), and its line of the release notes becomes pending (releaseNote), all at once. When an AI completes it without the user's OK on its close request, the user gets a ticket completed mail: give report (what was done, in Markdown, up to " +
    COMPLETED_REPORT_MAX +
    " characters) for its body. Refused when the project has no done lane (the user chooses it in the project settings) or the ticket is in it already. Moving a ticket into the done lane in any other way is refused; to take a ticket out of the done lane again, change its lane with ticket-update, and assign workrooms again if needed. The workrooms that had it as their current work are told that their current work ended, and so is the administrator's workroom (matomezu sends these; you do not). Returns the done lane and the released workrooms' ids.",
  target: TICKET.id,
  writes: [HISTORY.id, MAIL.id],
  reads: (_args, actor) => [
    ...readsBy(actor),
    ...(isUser(actor) ? [] : [...READS_OKAYED_CLOSE_REQUESTS(), ...readsMailSender(actor)]),
  ],
  args: zod.strictObject({ report: zod.string().trim().min(1).max(COMPLETED_REPORT_MAX).optional() }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the ticket to complete with on.record" }
    const project = projectOf(ctx, now.project)
    if (project === NO_RECORD) return { declined: "the project of the ticket is not there" }
    if (project.doneLane === undefined)
      return { declined: "the project has no done lane: the user chooses it in the project settings" }
    if (inDoneLane(project, now.lane)) return { declined: "the ticket is completed already" }
    const by = byOf(ctx.actor, ctx)
    if (!by) return { declined: "the workroom of the AI is not there" }
    const mail = unaskedMail(
      ctx,
      by,
      { subject: TICKET.id, id: now.id },
      {
        label: ticketLabel(project.prefix ?? "", now.number),
        name: now.name,
        ...(args.report ? { report: args.report } : {}),
      },
    )
    const historyId = ctx.newId()
    const next = {
      ...now,
      lane: project.doneLane,
      assignees: [],
      updatedAt: ctx.now,
      releaseNote: { state: "pending" as const },
      completedAt: ctx.now,
    }
    return {
      next,
      others: [
        {
          subject: HISTORY.id,
          id: historyId,
          record: {
            id: historyId,
            ticket: now.id,
            topic: TOPIC.complete,
            text: "",
            at: ctx.now,
            by,
            ...(now.assignees.length > 0 ? { released: now.assignees } : {}),
          },
        },
        ...(mail ? [{ subject: MAIL.id, id: mail.id, record: mail }] : []),
      ],
      result: { lane: project.doneLane, released: now.assignees },
    }
  },
})

// AI が、利用者の OK の無いまま作業 work を完了にしたときの、チケット完了郵便（出さないなら undefined）。
// 利用者が完了にしたとき・OK のあとの完了・送り手の決まらないアクター（ほかのホストの AI）からは出さない
function unaskedMail(
  ctx: ActionContext,
  by: By,
  work: { subject: string; id: string },
  props: { label: string; name: string; report?: string },
) {
  if (by.kind !== "ai") return undefined
  if (okayedToClose(Object.values(ctx.records?.[CLOSE_REQUEST] ?? {}), work)) return undefined
  const added = mailAdded(mailNumbered(ctx), {
    mail: TICKET_COMPLETED_MAIL.id,
    from: by.workroom.name,
    sentAt: ctx.now,
    to: { kind: work.subject, id: work.id },
    props,
  })
  return "declined" in added ? undefined : added.next
}
