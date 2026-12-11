// 閉じる頼みの行: AI がカレントチケットを閉じてよいかを尋ねた（base のクローズリクエストができた）ら、そのチケットの履歴に 1 行書く。
// 書いた者は尋ねたワークルームの AI（フォローステップは行った者を受けないので、クローズリクエストのワークルームから写す）。
// 郵便を消すとクローズリクエストは消えるが、行は残る
import { type FollowStepDef, NO_RECORD, REMOVED, type RecordOf, type SubjectId } from "../../../plugin-api"
import { workroomIn } from "../../base"
import { byRoom, WORKROOM_SUBJECT } from "../by"
import { TICKET } from "../ticket/ticket"
import { closeAskRow, HISTORY_SUBJECT } from "./rows"

const CLOSE_REQUEST_SUBJECT = "@matomezu/base:close-request" satisfies SubjectId

// 応じる変わり: チケットの作業についてクローズリクエストができた（直す・消すには応じない）
const askedTicket = (
  before: RecordOf<typeof CLOSE_REQUEST_SUBJECT> | typeof NO_RECORD,
  after: RecordOf<typeof CLOSE_REQUEST_SUBJECT> | typeof REMOVED,
) => (before === NO_RECORD && after !== REMOVED && after.work.subject === TICKET.id ? after : undefined)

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
    const room = workroomIn(ctx, asked.workroom)
    if (room === NO_RECORD) return {}
    const by = byRoom(room)
    return {
      records: [closeAskRow({ id: ctx.newId(), ticket: asked.work.id, at: asked.openedAt, by }, asked.workroom)],
    }
  },
}
