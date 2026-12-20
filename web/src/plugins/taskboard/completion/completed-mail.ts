// チケット完了郵便: AI が、利用者の OK（クローズリクエストの OK 済み）の無いまま チケットを完了にしたときに、ticket-complete が 1 通足す。送り手はその AI。
// 行き先はそのチケット。利用者の OK のあとの完了と、利用者が自分で完了にしたときは出さない
import { z } from "zod"
import { kit } from "../kit"

// 完了の申告の文の上限
export const COMPLETED_REPORT_MAX = 300

const CompletedMailSchema = z.strictObject({
  label: z.string().max(40), // チケットの見せ方（番号）
  name: z.string().max(200), // チケットの名前
  report: z.string().min(1).max(COMPLETED_REPORT_MAX).optional(), // AI が完了に添えた文（Markdown）
})
export type CompletedMailProps = z.output<typeof CompletedMailSchema>

export const TICKET_COMPLETED_MAIL = kit.defineMail({
  id: "ticket-completed-mail",
  title: "Ticket completed mail",
  aiDescription: "Sent by itself when an AI completes a ticket without the user's OK.",
  props: CompletedMailSchema,
  aiBrief: (p: CompletedMailProps) => `${p.label} ${p.name}`.trim(),
  shown: {
    title: (p: CompletedMailProps, t) =>
      t(kit.message("Ticket completed: {ticket}"), { ticket: `${p.label} ${p.name}`.trim() }),
    body: (p: CompletedMailProps) => p.report ?? "",
  },
})
