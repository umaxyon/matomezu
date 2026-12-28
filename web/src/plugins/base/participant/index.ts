// 参加者・ワークルーム・管理者の印: 参加者リストのデータ（対象の定義。レコード）。
// ワークルームは名前・鳥・配色を持つ独立したデータ（id は振り直さない）。空室は、入っている参加者がいないワークルーム（ワークルームの側には持たない）。
// 参加者は AI のセッションが入る記録で、要求中（requested）か、受け入れ済みでワークルームに入っている（joined。そのワークルームの id を持つ）。
// 管理者の印（admin-mark.ts）は全体に 1 つ（id は "admin"。ワークルームの id か "none" か後任待ち）。アクションは READS_ADMIN で読み、adminWorkroom・isAdminActor で引く。
// 書き換えるのは、利用者の admin-set と、管理者がいないときにワーカーを受け入れる participant-accept。管理者のワークルームが消えると、同じ書き込みで core が後任待ちにする（消えた先の片付け）。
// 要求する participant-request は AI も行え、ほかは利用者だけ。要求中の参加者は、受け入れる participant-accept・断る participant-decline・キャンセルする participant-cancel で終わる
// （断りとキャンセルは AI への知らせが違う。キャンセルは、言われたら頼み直してよい）。participant-accept は、入るワークルームを作る・いる参加者を外す・捨てるワークルームを消す・
// 管理者がいなければ入れたワークルームを管理者にする、まで 1 つのアクションで行う。
// workroom-remove も、いる参加者を一緒に外す。外す参加者は id で渡し、渡した参加者がそのワークルームにいるときだけ外す（生きているかは、ダイアログが見る）
import type { z } from "zod"
import type { PARTICIPANT } from "./participant-subject"
import type { WORKROOM } from "./workroom"

export { AFTER_SWITCH, type AfterSwitch, workroomActivitiesFrom, workroomWorkFrom } from "./activity"
export { ADMIN_SET } from "./admin-actions"
export { ADMIN_BOOK, ADMIN_BOOK_PERMISSION, FOLLOW_ADMIN_BOOK, NO_ADMIN_BOOK, NOTIFY_ADMIN_CHANGE } from "./admin-book"
export {
  ADMIN_MARK,
  ADMIN_MARK_ID,
  adminWorkroom,
  adminWorkroomIn,
  isAdminActor,
  isAdminActorIn,
  isChosenAdminWorkroomIn,
  READS_ADMIN,
} from "./admin-mark"
export { instructionsIn } from "./ai-instructions"
export { aiUiText } from "./ai-ui"
export {
  PARTICIPANT_ACCEPT,
  PARTICIPANT_CANCEL,
  PARTICIPANT_DECLINE,
  PARTICIPANT_MODEL,
  PARTICIPANT_REJOIN,
  PARTICIPANT_REMOVE,
  PARTICIPANT_REQUEST,
} from "./join-actions"
export { type AiJoinedPage, type AiWorkLibrary, type BriefingPart, joinedBriefingIn } from "./joined-briefing"
export { LISTED_WORKROOMS_SETTING } from "./listed-workrooms"
export { myWorkdeskIn } from "./my-workdesk"
export { OPEN_BUTTON, openChoiceIn } from "./open-choice"
export { JOINED_MESSAGE, PARTICIPANT, readsParticipantsIn } from "./participant-subject"
export { aiProgramOf } from "./program"
export { REFRESH_ASK } from "./refresh-ask"
export { handoffDueIn, REFRESH_REQUEST } from "./refresh-request"
export { showRefusalIn } from "./show-rule"
export { TOUR_AI_MAKE, TourAISchema } from "./tour-ai"
export { WAIT_ALLOW } from "./wait-allow"
export { FOLLOW_HANDOFF_GONE, FOLLOW_WORK_CHANGED } from "./work-change"
export { leftTitleIn, SESSION_RENAME, workTitleIn } from "./work-title"
export { type FoundWorkerBook, NO_WORKER_BOOK, workerBookReadsOf } from "./worker-book"
export {
  FOLLOW_WORK_ENDED,
  FOLLOW_WORK_RENAMED,
  FOLLOW_WORKROOM_BOOK,
  WORK_SUBJECTS_CHECK,
  workEnded,
} from "./worker-book-follow"
export { WORKER_BOOK } from "./worker-book-permission"
export {
  WORKER_BOOK_OWNER,
  WORKER_PAGE_ADD,
  type WorkerBookEdit,
  withWorkerBook,
  withWorkroomBook,
} from "./worker-page-add"
export { WORKER_PAGE_TITLE } from "./worker-page-title"
export { birdCopyNow, READS_WORKROOM_KEYS, WORKROOM, WORKROOM_NAME_MAX, workroomIn } from "./workroom"
export { WORKROOM_ADD, WORKROOM_REMOVE, WORKROOM_UPDATE } from "./workroom-actions"
export { isWorkroomPage, type WorkroomPage, withBackyardPages } from "./workroom-pages"

// データの型（画面の見た目は、ここから読む）
export type Participant = z.output<typeof PARTICIPANT.record>
export type Workroom = z.output<typeof WORKROOM.record>
export { PARTICIPANT_ALIVE } from "./alive"
export {
  CONTEXT_SCALE,
  type ContextGauge,
  type ContextScale,
  contextGauge,
  NO_CONTEXT_USE,
} from "./context-gauge"
export {
  AI_JOIN_GUIDE_DIALOG,
  AI_JOIN_GUIDE_OPEN,
  JOIN_REQUEST_DIALOG,
  PARTICIPANT_JOIN_DIALOG,
  PARTICIPANT_WELCOME_DIALOG,
  PENDING_MESSAGE_DIALOG,
  PERMISSION_ASK_DIALOG,
  TOOL_DENIED_DIALOG,
} from "./dialogs"
export { modelText, NO_EFFORT } from "./live"
export {
  NO_AI_UI,
  NO_BRANCH,
  NO_MODEL,
  NO_OCCUPANT,
  NOT_CALLED,
  NOT_REQUESTED,
  NOT_STALLED,
  type WorkroomRow,
  type WorkroomState,
} from "./rows"
export type { Presence } from "./workroom"
