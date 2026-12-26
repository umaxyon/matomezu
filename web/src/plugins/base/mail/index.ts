// 郵便: 送り手（AI など）から利用者へ届く物。郵便 1 通は対象の定義 mail のレコード 1 件で、届いた順は番号 order（mail.ts）。
// base の郵便の種類は手紙（letter。題・本文など）。送るのは mail-send（AI も送れる）、見た・行き先を見た・消すは利用者だけ（on の record で郵便を指す）。
// 既読は 2 つ: 利用者が郵便を開いて見た時点 seenAt（画面の未読の数はこれで数える）と、郵便が示した物を見た時点 visitedAt（AI は read_records でこれを知る）

export { MAIL_LETTER, MAIL_REMOVE, MAIL_SEEN, MAIL_SEND, MAIL_VISITED } from "./actions"
export { FOLLOW_ASK_TOLD, PROPOSAL_ASK, PROPOSAL_CHECK } from "./ask"
export { MAIL_ATTACHMENT_PLACE } from "./attachment-place"
export { packedForMail } from "./carry"
export { OUTBOX_LETTER_WRITE_DIALOG } from "./dialogs"
export { INBOX_AI, INBOX_SECTION, INBOX_SECTION_CHECK, INBOX_USER } from "./inbox-section"
export { FOLLOW_MAILBOX_LIMIT } from "./limit"
export type { Mail } from "./mail"
export {
  MAIL_RECEIVE,
  OUTBOX_LETTER,
  OUTBOX_LETTER_KEEP,
  OUTBOX_LETTER_REMOVE,
  OUTBOX_LETTER_SEND,
  OUTBOX_LETTER_UNDELIVERED,
} from "./outbox-letter"
export { MAIL_KIND_OWNER } from "./owner"
export {
  onOffText,
  PROPOSABLE_CHECK,
  type ProposedChange,
  type ProposedFollow,
  type ProposedText,
  proposable,
  proposableSettings,
  proposedChange,
} from "./proposable"
export { MAIL_PROPOSAL, PROPOSAL_APPLY, PROPOSAL_APPLY_PAGE, PROPOSAL_SEND, PROPOSAL_SETTLE } from "./proposal"
export {
  MAIL,
  MAIL_SENDER_SUBJECTS,
  mailAdded,
  mailboxOf,
  mailNumbered,
  type NewMail,
  READS_MAIL_SENDER_ROOMS,
  readsMailSender,
  workroomNameIn,
} from "./subject"

export { ENTRY_MAIL, LETTER_WRITE_ON } from "./write-commands"

import type {} from "./awaits"
import type {} from "./shown"

export {
  MAILBOX_KEY_SCOPE,
  MAILBOX_KEYS,
  MAILBOX_OPEN,
  MAILBOX_PICK_MOVE,
  MAILBOX_SCREEN,
  MAILBOX_SCREEN_CLOSE,
  MAILBOX_SCREEN_EXPAND,
} from "./screen"
export { type MAIL_BIRD_VISIT, MAIL_STATES, type MAILBOX_PICKED, type MAILBOX_REVEAL, type MAILBOX_TAB } from "./states"
export {
  INBOX_AI_TAB_LANDMARK,
  INBOX_LIST_LANDMARK,
  INBOX_PEOPLE_TAB_LANDMARK,
  INBOX_QUESTION_TAB_LANDMARK,
  INBOX_TABS_LANDMARK,
  MAIL_CHECK_ALL_LANDMARK,
  MAIL_CHECK_LANDMARK,
  MAIL_LANDMARKS,
  MAIL_OPEN_BUTTON_LANDMARK,
  MAIL_OPENED_LANDMARK,
  MAIL_REMOVE_CHECKED_LANDMARK,
  MAIL_ROW_LANDMARK,
  MAIL_SENDER_LINE_LANDMARK,
  MAIL_TEXT_LANDMARK,
  MAIL_TOUR,
  MAILBOX_WHOLE_LANDMARK,
  OUTBOX_WRITE_LANDMARK,
  QUESTION_OPEN_BUTTON_LANDMARK,
} from "./tour"
export { TOUR_MAILS_MAKE } from "./tour-data"
export { MAILBOX_UNREAD } from "./unread-setting"
