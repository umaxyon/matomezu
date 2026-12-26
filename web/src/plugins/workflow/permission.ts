// 認可ステップ close-after-ok: ワークフローの守り「利用者の OK が無いまま、AI が完了にするのを止める」が On のプロジェクトでは、
// AI がチケットを完了にできるのは、取り込む前だけ確認を受ける作業で承認があるとき（旧クローズリクエストの OK 済みを含む）。
// OK は作業に付くので、どのワークルームの AI が完了にしてもよい。利用者は止めない。確認を受けないプロジェクトでは効かない
import { isUser } from "../../plugin-api"
import { okayedToClose, workEnded } from "../base"
import { ASSIGNMENT, approvedBeforeDelivery, DELIVERY_REVIEW } from "./assignment"
import { kit } from "./kit"
import { guarded, PROJECT, TICKET, WORKFLOW } from "./settings"

const CLOSE_REQUEST = "@matomezu/base:close-request"

// チケットのレコード record の id とプロジェクト（形が合わなければ undefined）
function ticketOf(record: unknown): { id: string; project: string } | undefined {
  if (typeof record !== "object" || record === null) return undefined
  const { id, project } = record as { id?: unknown; project?: unknown }
  return typeof id === "string" && typeof project === "string" ? { id, project } : undefined
}

export const CLOSE_AFTER_OK = kit.definePermission({
  id: "close-after-ok",
  title: "Complete after OK",
  aiDescription: `the user's workflow lets an AI complete a ticket only with approval: follow the workflow review timing and wait`,
  readsSubjects: () => [CLOSE_REQUEST, WORKFLOW.id, PROJECT, ASSIGNMENT.id, DELIVERY_REVIEW.id],
  // 完了にしたかは、行った後のチケットで分かる
  denies: () => false,
  keeps: (c, input) => {
    if (c.kind !== "record" || c.subject !== TICKET || isUser(c.actor)) return true
    if (!workEnded(input.catalog, input.readAfter, TICKET, c.before, c.after)) return true
    const ticket = ticketOf(c.after)
    if (!ticket) return true
    const settings = WORKFLOW.record.safeParse(input.read.record(WORKFLOW.id, ticket.project)).data
    if (!settings || settings.review === "never" || !guarded(settings, "stopUnaskedClose")) return true
    if ((settings.review ?? "before") === "before" && approvedBeforeDelivery(input.read, ticket.id)) return true
    return okayedToClose(input.read, { subject: TICKET, id: ticket.id })
  },
})
