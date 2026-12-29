// Git の変更は次に受けるチケットから。再参加でも同じ選択を使えるようにカレントワークと一緒に記録する。
import { z } from "zod"
import { type FollowStepDef, NO_RECORD, REMOVED, type RecordReader, type WorkKey } from "../../plugin-api"
import { ANSWER_RECEIPT, ANSWER_SHEET, WORKROOM } from "../base"
import { kit } from "./kit"
import { CURRENT_WORK, empty, GIT, guarded, PROJECT, type Settings, TICKET, WORKFLOW } from "./settings"

const projectOfTicket = z.object({ project: z.string() })
const reviewFields = z.strictObject({ sheet: z.string(), page: z.string(), choice: z.string(), approved: z.boolean() })

// 取り込みの確認はチケットごとに最新の1件。回答が来た時のカレントチケットには依存しない
export const DELIVERY_REVIEW = kit.defineSubject({
  id: "delivery-review",
  title: "Delivery review",
  aiDescription: "The latest review before delivery of a ticket, by ticket id.",
  record: reviewFields.extend({ id: z.string().min(1), workroom: z.string().min(1), git: z.enum(GIT).optional() }),
  keys: { sheet: { type: "text", of: r => r.sheet }, workroom: { type: "text", of: r => r.workroom } },
  refers: r => [
    { subject: TICKET, id: r.id },
    { subject: WORKROOM.id, id: r.workroom },
  ],
  boundRecords: [
    { subject: TICKET, reads: gone => ({ id: gone }), without: () => REMOVED },
    { subject: WORKROOM.id, reads: gone => ({ where: [{ key: "workroom", eq: gone }] }), without: () => REMOVED },
  ],
})

const ASSIGNED = z.strictObject({
  id: z.string().min(1),
  ticket: z.string().min(1),
  git: z.enum(GIT).optional(),
  review: reviewFields.optional(), // 前の版が書いた確認（新しい確認は DELIVERY_REVIEW に書く）。切り替えるときにチケットに移す
})
export const ASSIGNMENT = kit.defineSubject({
  id: "assignment",
  title: "Git",
  aiDescription: "Git choice when a workroom received its current ticket.",
  record: ASSIGNED,
  keys: { ticket: { type: "text", of: r => r.ticket } },
  refers: r => [
    { subject: CURRENT_WORK, id: r.id },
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
    reads: [TICKET, WORKFLOW.id, kit.name("assignment"), DELIVERY_REVIEW.id],
    rulesFor: (workroom, work, read, status) => {
      const settings = settingsOfWork(work, read)
      const review = settings.review ?? "before"
      const assigned = ASSIGNED.safeParse(read.record(kit.name("assignment"), workroom)).data
      const git = assigned && assigned.ticket === work.id ? assigned.git : settings.git
      const before = work.subject === TICKET && git !== "none" && (review === "before" || review === "both")
      const approved = work.subject === TICKET && approvedBeforeDelivery(read, work.id)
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
export const SNAPSHOT: FollowStepDef<typeof CURRENT_WORK> = {
  watches: CURRENT_WORK,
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

// 前の版がワークルームの記録に書いた確認も、担当のまま別の作業に移るときに残す。新しい確認を上書きしない
export const KEEP_REVIEW: FollowStepDef<typeof ASSIGNMENT.id> = {
  watches: ASSIGNMENT.id,
  writes: [DELIVERY_REVIEW.id],
  reads: ({ before }) =>
    before !== NO_RECORD && before.review
      ? [
          { subject: TICKET, id: before.ticket },
          { subject: DELIVERY_REVIEW.id, id: before.ticket },
        ]
      : [],
  follow: ({ before, after }, ctx) => {
    if (before === NO_RECORD || !before.review || (after !== REMOVED && after.ticket === before.ticket)) return {}
    const id = before.ticket
    const t = z.object({ assignees: z.array(z.string()) }).safeParse(ctx.record(TICKET, id)).data
    if (!t?.assignees.includes(before.id) || ctx.record(DELIVERY_REVIEW.id, id) !== NO_RECORD) return {}
    return {
      records: [
        { subject: DELIVERY_REVIEW.id, id, record: { id, workroom: before.id, git: before.git, ...before.review } },
      ],
    }
  },
}

// 確認した担当を外したときは、再び担当にしても以前の OK は使わない
export const END_REVIEW: FollowStepDef<typeof TICKET> = {
  watches: TICKET,
  writes: [DELIVERY_REVIEW.id],
  reads: ({ id, before, after }) =>
    before !== NO_RECORD && after !== REMOVED && before.assignees.some(room => !after.assignees.includes(room))
      ? [{ subject: DELIVERY_REVIEW.id, id }]
      : [],
  follow: ({ id, after }, ctx) => {
    const review = DELIVERY_REVIEW.record.safeParse(ctx.records[DELIVERY_REVIEW.id]?.[id]).data
    if (!review || after === REMOVED || after.assignees.includes(review.workroom)) return {}
    return { records: [{ subject: DELIVERY_REVIEW.id, id, record: REMOVED }] }
  },
}

// 専用の問いを出し直したら前の承認は使わない
export const REVIEW_OPENED: FollowStepDef<typeof ANSWER_SHEET.id> = {
  watches: ANSWER_SHEET.id,
  writes: [DELIVERY_REVIEW.id, ASSIGNMENT.id],
  reads: ({ before, after }) =>
    before === NO_RECORD && after !== REMOVED && after.delivery ? [{ subject: ASSIGNMENT.id, where: [] }] : [],
  follow: ({ before, after }, ctx) => {
    if (before !== NO_RECORD || after === REMOVED || !after.delivery) return {}
    const workroom = after.workroom
    const current = ASSIGNED.safeParse(ctx.record(ASSIGNMENT.id, workroom)).data
    if (!current) return {}
    const id = current.ticket
    const record = { id, workroom, git: current.git, ...after.delivery, sheet: after.id, approved: false }
    // 前の版がワークルームの記録に書いた、同じチケットの承認も消す。今回の担当が外れても前の OK は戻らない
    const cleared = Object.values(ctx.records[ASSIGNMENT.id] ?? {}).flatMap(value => {
      const assignment = ASSIGNED.safeParse(value).data
      if (assignment?.ticket !== id || !assignment.review) return []
      const { review: _, ...rest } = assignment
      return [{ subject: ASSIGNMENT.id, id: rest.id, record: rest }]
    })
    return { records: [{ subject: DELIVERY_REVIEW.id, id, record }, ...cleared] }
  },
}

// サブミットした控えで、開いたときの承認の選択肢だけを選んだことを確かめる
export const REVIEW_ANSWERED: FollowStepDef<typeof ANSWER_RECEIPT.id> = {
  watches: ANSWER_RECEIPT.id,
  writes: [DELIVERY_REVIEW.id, ASSIGNMENT.id],
  reads: ({ after }) =>
    after === REMOVED
      ? []
      : [
          { subject: DELIVERY_REVIEW.id, where: [{ key: "sheet", eq: after.id }] },
          { subject: ASSIGNMENT.id, id: after.workroom },
        ],
  follow: ({ before, after }, ctx) => {
    if (before !== NO_RECORD || after === REMOVED) return {}
    const workroom = after.workroom
    const current = ASSIGNED.safeParse(ctx.record(ASSIGNMENT.id, workroom)).data
    const saved = DELIVERY_REVIEW.record.safeParse(Object.values(ctx.records[DELIVERY_REVIEW.id] ?? {})[0]).data
    const review = saved ?? current?.review
    if (!review || review.sheet !== after.id || (saved && saved.workroom !== workroom)) return {}
    const answer = z.object({ chosen: z.tuple([z.literal(review.choice)]) })
    if (!answer.safeParse(after.answers[review.page]).success) return {}
    if (saved) return { records: [{ subject: DELIVERY_REVIEW.id, id: saved.id, record: { ...saved, approved: true } }] }
    // 前の版がワークルームの記録に書いた問い。新しい確認が別にあれば、そちらを優先する
    if (!current?.review) return {}
    return {
      records: [
        { subject: ASSIGNMENT.id, id: workroom, record: { ...current, review: { ...current.review, approved: true } } },
      ],
    }
  },
}

export function approvedBeforeDelivery(read: RecordReader, ticket: string): boolean {
  const review = DELIVERY_REVIEW.record.safeParse(read.record(DELIVERY_REVIEW.id, ticket)).data
  if (review) return review.git !== "none" && review.approved
  return read.find(ASSIGNMENT.id, [{ key: "ticket", eq: ticket }]).some(r => {
    const a = ASSIGNED.safeParse(r).data
    return a?.git !== "none" && a?.review?.approved
  })
}
