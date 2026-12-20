// Git の変更は次に受けるチケットから。再参加でも同じ選択を使えるようにカレントワークと一緒に記録する。
import { z } from "zod"
import { type FollowStepDef, NO_RECORD, REMOVED, type RecordReader, type WorkKey } from "../../plugin-api"
import { kit } from "./kit"
import { empty, GIT, guarded, type Settings, TICKET, WORKFLOW } from "./settings"

const CURRENT = "@matomezu/taskboard:current-work"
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
      const settings = settingsOfWork(work, read)
      return {
        merge: guarded(settings, "mergeNudge"),
        goOn: guarded(settings, "goOnNudge"),
        worktree: guarded(settings, "worktreeNudge"),
      }
    },
  },
  // チケットを閉じてよいか尋ねるとき: 確認を受ける時と、受けたときの Git から、OK のあと。申告は守りのとおり
  aiCloseRequestRules: {
    reads: [TICKET, WORKFLOW.id, kit.name("assignment")],
    rulesFor: (workroom, work, read) => {
      const settings = settingsOfWork(work, read)
      const review = settings.review ?? "before"
      const assigned = ASSIGNED.safeParse(read.record(kit.name("assignment"), workroom)).data
      const git = assigned && assigned.ticket === work.id ? assigned.git : settings.git
      const afterOk =
        git === "none" ? "close" : review === "before" ? "ai-closes" : review === "both" ? "ask-again" : "close"
      return { afterOk, asksChecks: review !== "never" && guarded(settings, "reportChecks") }
    },
  },
})

const ASSIGNED = z.object({ ticket: z.string(), git: z.enum(GIT).optional() })

// 作業 work（チケットなら、そのプロジェクト）のワークフローの設定（無ければ初めの設定）
function settingsOfWork(work: WorkKey, read: RecordReader): Settings {
  const project =
    work.subject === TICKET ? projectOfTicket.safeParse(read.record(TICKET, work.id)).data?.project : undefined
  const found = project ? WORKFLOW.record.safeParse(read.record(WORKFLOW.id, project)).data : undefined
  return found ?? empty(project ?? "")
}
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
