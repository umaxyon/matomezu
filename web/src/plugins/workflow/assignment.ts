// Git の変更は次に受けるチケットから。再参加でも同じ選択を使えるようにカレントワークと一緒に記録する。
import { z } from "zod"
import { type FollowStepDef, NO_RECORD, REMOVED } from "../../plugin-api"
import { kit } from "./kit"
import { GIT, guarded, WORKFLOW } from "./settings"

const CURRENT = "@matomezu/taskboard:current-work"
const TICKET = "@matomezu/taskboard:ticket"
const projectOfTicket = z.object({ project: z.string() })
export const ASSIGNMENT = kit.defineSubject({
  id: "assignment",
  title: "Git",
  aiDescription: "Git choice when a workroom received its current ticket.",
  record: z.strictObject({ id: z.string().min(1), ticket: z.string().min(1), git: z.enum(GIT).optional() }),
  refers: r => [
    { subject: CURRENT, id: r.id },
    { subject: TICKET, id: r.ticket },
  ],
  // チケットの作業には、そのプロジェクトのワークフローの守りのとおりに催促を送る
  aiNudgeRules: {
    reads: [TICKET, WORKFLOW.id],
    rulesFor: (_workroom, work, read) => {
      const project =
        work.subject === TICKET ? projectOfTicket.safeParse(read.record(TICKET, work.id)).data?.project : undefined
      const settings = project ? WORKFLOW.record.safeParse(read.record(WORKFLOW.id, project)).data : undefined
      if (!settings) return { merge: true, goOn: true }
      return { merge: guarded(settings, "mergeNudge"), goOn: guarded(settings, "goOnNudge") }
    },
  },
})
export const SNAPSHOT: FollowStepDef<typeof CURRENT> = {
  watches: CURRENT,
  writes: [ASSIGNMENT.id],
  reads: ({ after, id }) =>
    after === REMOVED || after.ticket === NO_RECORD
      ? [{ subject: ASSIGNMENT.id, id }]
      : [
          { subject: TICKET, id: after.ticket },
          { subject: WORKFLOW.id, where: [], keysOnly: true },
        ],
  follow: ({ before, after, id }, ctx) => {
    if (after === REMOVED || after.ticket === NO_RECORD) {
      if (ctx.record(ASSIGNMENT.id, id) === NO_RECORD) return {}
      return { records: [{ subject: ASSIGNMENT.id, id, record: REMOVED }] }
    }
    if (before !== NO_RECORD && before.ticket === after.ticket) return {}
    const ticket = after.ticket
    const found = projectOfTicket.safeParse(ctx.record(TICKET, ticket))
    if (!found.success) return {}
    const settings = WORKFLOW.record.safeParse(ctx.record(WORKFLOW.id, found.data.project))
    const git = settings.success ? settings.data.git : undefined
    return { records: [{ subject: ASSIGNMENT.id, id, record: { id, ticket, git } }] }
  },
}
