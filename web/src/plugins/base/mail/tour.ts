// 郵便の使い方のツアー「郵便の読み方」と、そのスポットが指すランドマーク（郵便箱の画面が描く物に付ける名前）。
// スポットは郵便箱の画面を窓に出して見せる（郵便箱の画面を中に描くスクリーンがあれば、その中に出す。定義の viewsInside）。
// 準備（tour-refs.tsx。郵便箱の画面が結ぶ）は、郵便を選ぶ・タブを替えるだけで、読んだことにはしない
import { kit } from "../kit"
import { LANDMARK } from "../landmark/landmark"
import { USAGE_TOUR } from "../usage-tour/usage-tour"
import { MAILBOX_SCREEN } from "./screen"

// 郵便箱の画面の全体
export const MAILBOX_WHOLE_LANDMARK = kit.defineEnumValue({
  id: "mailbox-whole",
  enum: LANDMARK.id,
  title: "Mailbox screen",
  aiDescription: "The whole mailbox: the inbox and outbox on the left, and the chosen mail or letter on the right.",
  data: {},
})

// 受信トレイの区分と送信箱のタブの並び
export const INBOX_TABS_LANDMARK = kit.defineEnumValue({
  id: "inbox-tabs",
  enum: LANDMARK.id,
  title: "Mailbox tabs",
  aiDescription:
    "The tabs at the top left of the mailbox: the inbox sections (questions, AI, people) with their unread counts, and the outbox.",
  data: {},
})

// 受信トレイの一覧（送信箱のタブでは、レターの一覧）。指すと、何も選んでいなければ最初の郵便を選ぶ
export const INBOX_LIST_LANDMARK = kit.defineEnumValue({
  id: "inbox-list",
  enum: LANDMARK.id,
  title: "Inbox list",
  aiDescription:
    "The list of mail in the chosen tab of the mailbox (the letters, in the outbox). Pointing at it chooses the first mail, if none is chosen, without marking it read.",
  data: {},
})

// 開いた郵便。指すと、何も選んでいなければ最初の郵便を選ぶ
export const MAIL_OPENED_LANDMARK = kit.defineEnumValue({
  id: "mail-opened",
  enum: LANDMARK.id,
  title: "Opened mail",
  aiDescription:
    "The right part of the mailbox, showing the chosen mail: its body and buttons. Pointing at it chooses the first mail, if none is chosen, without marking it read.",
  data: {},
})

// 受信トレイの区分「質問」のタブ。指すと、そのタブにする
export const INBOX_QUESTION_TAB_LANDMARK = kit.defineEnumValue({
  id: "inbox-question-tab",
  enum: LANDMARK.id,
  title: "Questions tab",
  aiDescription: "The questions tab of the mailbox. Pointing at it shows the questions.",
  data: {},
})

// 郵便箱の画面の［書く］。指すと、送信箱のタブにする
export const OUTBOX_WRITE_LANDMARK = kit.defineEnumValue({
  id: "outbox-write",
  enum: LANDMARK.id,
  title: "Write button",
  aiDescription: "The Write button of the mailbox, to write a letter to a person. Pointing at it shows the outbox.",
  data: {},
})

export const MAIL_TOUR = kit.defineEnumValue({
  id: "mail-tour",
  enum: USAGE_TOUR.id,
  title: "Reading mail",
  aiDescription:
    "A usage tour of the mailbox: its tabs and unread counts, the list of mail, the opened mail and its buttons, the questions, and writing letters.",
  data: {
    spots: [
      { text: kit.message("Mail tour: mailbox"), landmark: MAILBOX_WHOLE_LANDMARK.id, view: MAILBOX_SCREEN.id },
      { text: kit.message("Mail tour: tabs"), landmark: INBOX_TABS_LANDMARK.id, view: MAILBOX_SCREEN.id },
      { text: kit.message("Mail tour: list"), landmark: INBOX_LIST_LANDMARK.id, view: MAILBOX_SCREEN.id },
      { text: kit.message("Mail tour: opened"), landmark: MAIL_OPENED_LANDMARK.id, view: MAILBOX_SCREEN.id },
      { text: kit.message("Mail tour: questions"), landmark: INBOX_QUESTION_TAB_LANDMARK.id, view: MAILBOX_SCREEN.id },
      { text: kit.message("Mail tour: write"), landmark: OUTBOX_WRITE_LANDMARK.id, view: MAILBOX_SCREEN.id },
    ],
  },
})

export const MAIL_LANDMARKS = [
  MAILBOX_WHOLE_LANDMARK,
  INBOX_TABS_LANDMARK,
  INBOX_LIST_LANDMARK,
  MAIL_OPENED_LANDMARK,
  INBOX_QUESTION_TAB_LANDMARK,
  OUTBOX_WRITE_LANDMARK,
]
