// Git の変更は次に受けるチケットから。再参加でも同じ選択を使えるようにカレントワークと一緒に記録する。
import { z } from "zod"
import { type FollowStepDef, NO_RECORD, REMOVED, type RecordReader, type WorkKey } from "../../plugin-api"
import { ANSWER_RECEIPT, ANSWER_SHEET } from "../base"
import { kit } from "./kit"
import { empty, GIT, guarded, PROJECT, type Settings, TICKET, WORKFLOW } from "./settings"

const CURRENT = "@matomezu/taskboard:current-work"
const projectOfTicket = z.object({ project: z.string() })
const ASSIGNED = z.strictObject({
  id: z.string().min(1),
  ticket: z.string().min(1),
  git: z.enum(GIT).optional(),
  review: z.strictObject({ sheet: z.string(), page: z.string(), choice: z.string(), approved: z.boolean() }).optional(),
})
export const ASSIGNMENT = kit.defineSubject({
  id: "assignment",
  title: "Git",
  aiDescription: "Git choice when a workroom received its current ticket.",
  record: ASSIGNED,
  keys: { ticket: { type: "text", of: r => r.ticket } },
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
    rulesFor: (workroom, work, read, status) => {
      const settings = settingsOfWork(work, read)
      const review = settings.review ?? "before"
      const assigned = ASSIGNED.safeParse(read.record(kit.name("assignment"), workroom)).data
      const git = assigned && assigned.ticket === work.id ? assigned.git : settings.git
      const before = work.subject === TICKET && git !== "none" && (review === "before" || review === "both")
      const approved = assigned?.ticket === work.id && assigned.review?.approved
      return {
        afterOk: "close",
        asksChecks: review !== "never" && guarded(settings, "reportChecks"),
        ...(before && (approved ? review === "before" : !status)
          ? {
              deliveryRequired: approved
                ? "After delivery use ticket-complete with report. No close request is needed."
                : "Before delivery use @matomezu/question:question-ask with review and wait for explicit approval. Only if nothing remains to deliver, give delivery (no-changes or delivered) and the result in body.",
            }
          : {}),
      }
    },
  },
})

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

// 既存のプロジェクトで設定を省いていた場合の扱いを保つため、新しく作った時だけ書く
export const INITIAL_REVIEW: FollowStepDef<typeof PROJECT> = {
  watches: PROJECT,
  writes: [WORKFLOW.id],
  follow: ({ id, before, after }) =>
    before === NO_RECORD && after !== REMOVED
      ? { records: [{ subject: WORKFLOW.id, id, record: { ...empty(id), review: "both" } }] }
      : {},
}

// 専用の問いを出し直したら前の承認は使わない。担当が替わった場合は SNAPSHOT が消す
export const REVIEW_OPENED: FollowStepDef<typeof ANSWER_SHEET.id> = {
  watches: ANSWER_SHEET.id,
  writes: [ASSIGNMENT.id],
  reads: ({ before, after }) =>
    before === NO_RECORD && after !== REMOVED && after.delivery ? [{ subject: ASSIGNMENT.id, id: after.workroom }] : [],
  follow: ({ before, after }, ctx) => {
    if (before !== NO_RECORD || after === REMOVED || !after.delivery) return {}
    const id = after.workroom
    const current = ASSIGNED.safeParse(ctx.record(ASSIGNMENT.id, id)).data
    if (!current) return {}
    const review = { ...after.delivery, sheet: after.id, approved: false }
    return { records: [{ subject: ASSIGNMENT.id, id, record: { ...current, review } }] }
  },
}

// サブミットした控えで、開いたときの承認の選択肢だけを選んだことを確かめる
export const REVIEW_ANSWERED: FollowStepDef<typeof ANSWER_RECEIPT.id> = {
  watches: ANSWER_RECEIPT.id,
  writes: [ASSIGNMENT.id],
  reads: ({ after }) => (after === REMOVED ? [] : [{ subject: ASSIGNMENT.id, id: after.workroom }]),
  follow: ({ before, after }, ctx) => {
    if (before !== NO_RECORD || after === REMOVED) return {}
    const id = after.workroom
    const current = ASSIGNED.safeParse(ctx.record(ASSIGNMENT.id, id)).data
    const review = current?.review
    if (!current || !review || review.sheet !== after.id) return {}
    const answer = z.object({ chosen: z.tuple([z.literal(review.choice)]) })
    if (!answer.safeParse(after.answers[review.page]).success) return {}
    return { records: [{ subject: ASSIGNMENT.id, id, record: { ...current, review: { ...review, approved: true } } }] }
  },
}

export function approvedBeforeDelivery(read: RecordReader, ticket: string) {
  return read.find(ASSIGNMENT.id, [{ key: "ticket", eq: ticket }]).some(r => {
    const a = ASSIGNED.safeParse(r).data
    return a?.git !== "none" && a?.review?.approved
  })
}
