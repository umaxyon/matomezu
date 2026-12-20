// 郵便の使い方のツアー「郵便の読み方」と、そのスポットが指すランドマーク（郵便箱の画面が描く物に付ける名前）。
// スポットは郵便箱の画面を窓に出して見せる（郵便箱の画面を中に描くスクリーンがあれば、その中に出す。定義の viewsInside）。
// 準備（tour-refs.tsx。郵便箱の画面が結ぶ）は、郵便を選ぶ・タブを替える・郵便にチェックを付けるだけで、読んだことにはしない
import { kit } from "../kit"
import { LANDMARK } from "../landmark/landmark"
import { TOUR_AI_MAKE } from "../participant/tour-ai"
import { PAGE_TOUR_BOOK_MAKE } from "../usage-tour/page-tour"
import { USAGE_TOUR } from "../usage-tour/usage-tour"
import { MAILBOX_SCREEN } from "./screen"
import { TOUR_MAILS_MAKE } from "./tour-data"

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

// 受信トレイの区分「AI」のタブ。指すと、そのタブにする
export const INBOX_AI_TAB_LANDMARK = kit.defineEnumValue({
  id: "inbox-ai-tab",
  enum: LANDMARK.id,
  title: "AI tab",
  aiDescription:
    "The tab of the mailbox with the mail from AIs, with its unread count. Pointing at it shows that mail.",
  data: {},
})

// 受信トレイの区分「人」のタブ。指すと、そのタブにする
export const INBOX_PEOPLE_TAB_LANDMARK = kit.defineEnumValue({
  id: "inbox-people-tab",
  enum: LANDMARK.id,
  title: "People tab",
  aiDescription: "The tab of the mailbox with the mail from people. Pointing at it shows that mail.",
  data: {},
})

// 一覧の郵便の 1 行（ツアー用の郵便にだけ付ける）。指すと、それを選ぶ
export const MAIL_ROW_LANDMARK = kit.defineEnumValue({
  id: "mail-row",
  enum: LANDMARK.id,
  title: "Mail in the list",
  aiDescription:
    "One mail in the list of the mailbox, during the usage tour of the mailbox (elsewhere it is not there; use the inbox list).",
  data: {},
})

// 一覧の郵便の 1 行のチェックボックス（ツアー用の郵便にだけ付ける）
export const MAIL_CHECK_LANDMARK = kit.defineEnumValue({
  id: "mail-check",
  enum: LANDMARK.id,
  title: "Check of a mail",
  aiDescription:
    "The checkbox of one mail in the list of the mailbox, during the usage tour of the mailbox (elsewhere it is not there).",
  data: {},
})

// 全選択のチェックボックス。指すと、受信トレイの一覧にする
export const MAIL_CHECK_ALL_LANDMARK = kit.defineEnumValue({
  id: "mail-check-all",
  enum: LANDMARK.id,
  title: "Check of all mail",
  aiDescription: "The checkbox above the inbox list that checks all mail shown in it. Pointing at it shows the inbox.",
  data: {},
})

// チェックした郵便を消すボタン。指すと、受信トレイの一覧にする
export const MAIL_REMOVE_CHECKED_LANDMARK = kit.defineEnumValue({
  id: "mail-remove-checked",
  enum: LANDMARK.id,
  title: "Remove button of the checked mail",
  aiDescription: "The button above the inbox list that removes the checked mail. Pointing at it shows the inbox.",
  data: {},
})

// 開いた郵便の送り手と時刻の行
export const MAIL_SENDER_LINE_LANDMARK = kit.defineEnumValue({
  id: "mail-sender-line",
  enum: LANDMARK.id,
  title: "Sender of the opened mail",
  aiDescription:
    "The line of the opened mail with its sender and the time it was sent. Pointing at it chooses a mail, if none is chosen.",
  data: {},
})

// 開いた郵便の題と本文
export const MAIL_TEXT_LANDMARK = kit.defineEnumValue({
  id: "mail-text",
  enum: LANDMARK.id,
  title: "Text of the opened mail",
  aiDescription: "The subject and the body of the opened mail. Pointing at it chooses a mail, if none is chosen.",
  data: {},
})

// 開いた郵便のボタンの並び（ツアー用の郵便にだけ付ける）。指すと、ブックを指す郵便を選ぶ
export const MAIL_OPEN_BUTTON_LANDMARK = kit.defineEnumValue({
  id: "mail-open-button",
  enum: LANDMARK.id,
  title: "Open button of the opened mail",
  aiDescription:
    "The buttons of the opened mail that open what it points at, during the usage tour of the mailbox (elsewhere it is not there; use the opened mail).",
  data: {},
})

// 開いたクエスチョン郵便のボタンの並び（ツアー用の郵便にだけ付ける）。指すと、その郵便を選ぶ
export const QUESTION_OPEN_BUTTON_LANDMARK = kit.defineEnumValue({
  id: "question-open-button",
  enum: LANDMARK.id,
  title: "Open button of the question mail",
  aiDescription:
    "The button of the opened question mail that opens its answer sheet, during the usage tour of the mailbox (elsewhere it is not there; use the opened mail).",
  data: {},
})

const view = MAILBOX_SCREEN.id

export const MAIL_TOUR = kit.defineEnumValue({
  id: "mail-tour",
  enum: USAGE_TOUR.id,
  title: "Reading mail",
  aiDescription:
    "A usage tour of the mailbox, on mail made only for the tour: the tabs and unread counts, a mail in the list, checking and removing mail, the opened mail and its button, a question and its answer sheet, mail from people, and writing letters.",
  data: {
    order: 70,
    // ツアー用の郵便は、その前に作ったブックを指す。質問のブックはそのあとに作る（前に作った物のうち、一番あとのブックを読むため）
    tourData: [
      TOUR_AI_MAKE.id,
      PAGE_TOUR_BOOK_MAKE.id,
      TOUR_MAILS_MAKE.id,
      "@matomezu/question:tour-question-make",
      kit.name("tour-answer-sheet-open"),
    ],
    needsExamples: true,
    spots: [
      { text: kit.message("Mail tour: mailbox"), landmark: MAILBOX_WHOLE_LANDMARK.id, view },
      { text: kit.message("Mail tour: AI tab"), landmark: INBOX_AI_TAB_LANDMARK.id, view },
      { text: kit.message("Mail tour: row"), landmark: MAIL_ROW_LANDMARK.id, view },
      { text: kit.message("Mail tour: check"), landmark: MAIL_CHECK_LANDMARK.id, view },
      { text: kit.message("Mail tour: check all"), landmark: MAIL_CHECK_ALL_LANDMARK.id, view },
      { text: kit.message("Mail tour: remove"), landmark: MAIL_REMOVE_CHECKED_LANDMARK.id, view },
      { text: kit.message("Mail tour: sender"), landmark: MAIL_SENDER_LINE_LANDMARK.id, view },
      { text: kit.message("Mail tour: text"), landmark: MAIL_TEXT_LANDMARK.id, view },
      { text: kit.message("Mail tour: open"), landmark: MAIL_OPEN_BUTTON_LANDMARK.id, view },
      { text: kit.message("Mail tour: questions"), landmark: INBOX_QUESTION_TAB_LANDMARK.id, view },
      { text: kit.message("Mail tour: answer"), landmark: QUESTION_OPEN_BUTTON_LANDMARK.id, view },
      { text: kit.message("Mail tour: people"), landmark: INBOX_PEOPLE_TAB_LANDMARK.id, view },
      { text: kit.message("Mail tour: write"), landmark: OUTBOX_WRITE_LANDMARK.id, view },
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
  INBOX_AI_TAB_LANDMARK,
  INBOX_PEOPLE_TAB_LANDMARK,
  MAIL_ROW_LANDMARK,
  MAIL_CHECK_LANDMARK,
  MAIL_CHECK_ALL_LANDMARK,
  MAIL_REMOVE_CHECKED_LANDMARK,
  MAIL_SENDER_LINE_LANDMARK,
  MAIL_TEXT_LANDMARK,
  MAIL_OPEN_BUTTON_LANDMARK,
  QUESTION_OPEN_BUTTON_LANDMARK,
]
