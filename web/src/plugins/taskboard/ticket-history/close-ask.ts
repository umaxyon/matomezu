// 閉じる頼みの行: AI がカレントチケットを閉じてよいかを尋ねた（base のクローズリクエストができた）ら、そのチケットの履歴に 1 行書く。
// 書いた者は尋ねたワークルームの AI（フォローステップはアクターを受けないので、クローズリクエストのワークルームから写す）。
// 郵便を消すとクローズリクエストは消えるが、行は残る
import type { FollowStepDef, RecordOf, SubjectId } from "../../../plugin-api"
import { byRoom, WORKROOM_SUBJECT } from "../by"
import { TICKET } from "../ticket/ticket"
import { closeAskRow, HISTORY_SUBJECT } from "./rows"

const CLOSE_REQUEST_SUBJECT = "@matomezu/base:close-request" satisfies SubjectId

// 応じる変わり: チケットの作業についてクローズリクエストができた（直す・消すには応じない）
const askedTicket = (before: unknown, after: unknown): RecordOf<typeof CLOSE_REQUEST_SUBJECT> | undefined => {
  if (before !== "none" || after === "removed") return undefined
  const asked = after as RecordOf<typeof CLOSE_REQUEST_SUBJECT>
  return asked.work.subject === TICKET.id ? asked : undefined
}

export const FOLLOW_CLOSE_ASK: FollowStepDef<typeof CLOSE_REQUEST_SUBJECT> = {
  watches: CLOSE_REQUEST_SUBJECT,
  writes: [HISTORY_SUBJECT],
  reads: change => {
    const asked = askedTicket(change.before, change.after)
    return asked ? [{ subject: WORKROOM_SUBJECT, id: asked.workroom }] : []
  },
  follow: (change, ctx) => {
    const asked = askedTicket(change.before, change.after)
    if (!asked) return {}
    const room = ctx.record(WORKROOM_SUBJECT, asked.workroom)
    if (room === "none" || room === undefined) return {}
    const by = byRoom(room as RecordOf<typeof WORKROOM_SUBJECT>)
    return {
      records: [closeAskRow({ id: ctx.newId(), ticket: asked.work.id, at: asked.openedAt, by }, asked.workroom)],
    }
  },
}
