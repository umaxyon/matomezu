// ツアーの場面を持つツアーが利用者に押させる、base の物のランドマーク。描くビューが useLandmarkRef で、押してよい間だけ付ける
// （付くときは aiDescription に書く。いつも付いているランドマークとは別の値にする）。
// ツアー用データの郵便・練習用の AI の物は、見せているツアーが作った物にだけ付ける（last-made.tsx）
import { kit } from "../kit"
import { LANDMARK } from "../landmark/landmark"

export const TOOL_SWITCH_TO_BIRD_LANDMARK = kit.defineEnumValue({
  id: "tool-switch-to-bird",
  enum: LANDMARK.id,
  title: "Change to the bird tool",
  aiDescription: "The switch of the tools in the control center, only while the tool is not the bird tool.",
  data: {},
})

export const NOTE_SEND_BUTTON_LANDMARK = kit.defineEnumValue({
  id: "note-send",
  enum: LANDMARK.id,
  title: "Send the note",
  aiDescription: "The button that sends the note being written in the note stand.",
  data: {},
})

export const NOTE_DIRECT_TAB_LANDMARK = kit.defineEnumValue({
  id: "note-direct-tab",
  enum: LANDMARK.id,
  title: "Direct orders tab",
  aiDescription: "The direct orders tab of the note stand, only while the other tab is shown.",
  data: {},
})

export const NOTE_HAND_BY_ADMIN_LANDMARK = kit.defineEnumValue({
  id: "note-hand-by-admin",
  enum: LANDMARK.id,
  title: "Ask the administrator to hand the work",
  aiDescription: "The button of the note stand that asks the administrator to hand the work to an AI.",
  data: {},
})

export const NOTE_PRACTICE_RECIPIENT_LANDMARK = kit.defineEnumValue({
  id: "note-practice-recipient",
  enum: LANDMARK.id,
  title: "Practice AI in the recipients",
  aiDescription: "The row of the practice AI in the recipients of the note stand, only while it is not chosen.",
  data: {},
})

export const NOTE_HAND_DIRECT_LANDMARK = kit.defineEnumValue({
  id: "note-hand-direct",
  enum: LANDMARK.id,
  title: "Hand the work to the practice AI",
  aiDescription:
    "The button of the note stand that hands the work to the chosen AI, only while the practice AI is chosen.",
  data: {},
})

export const INBOX_QUESTION_TAB_TO_OPEN_LANDMARK = kit.defineEnumValue({
  id: "inbox-question-tab-to-open",
  enum: LANDMARK.id,
  title: "Open the questions tab",
  aiDescription: "The questions tab of the mailbox, only while another tab is shown.",
  data: {},
})

export const INBOX_AI_TAB_TO_OPEN_LANDMARK = kit.defineEnumValue({
  id: "inbox-ai-tab-to-open",
  enum: LANDMARK.id,
  title: "Open the AI tab",
  aiDescription: "The AI tab of the mailbox, only while another tab is shown.",
  data: {},
})

export const TOUR_MAIL_ROW_LANDMARK = kit.defineEnumValue({
  id: "tour-mail-row",
  enum: LANDMARK.id,
  title: "Last mail of the tour",
  aiDescription: "The row of the mail a usage tour made last, only while it is not chosen.",
  data: {},
})

export const TOUR_MAIL_OPEN_LANDMARK = kit.defineEnumValue({
  id: "tour-mail-open",
  enum: LANDMARK.id,
  title: "Open what the mail of the tour points at",
  aiDescription: "The first button that opens what the mail a usage tour made last points at.",
  data: {},
})

export const TOUR_MAIL_CLOSE_OK_LANDMARK = kit.defineEnumValue({
  id: "tour-mail-close-ok",
  enum: LANDMARK.id,
  title: "Close the work of the tour",
  aiDescription: "The button that closes the work asked about in the mail a usage tour made last.",
  data: {},
})

export const PRESS_LANDMARKS = [
  TOOL_SWITCH_TO_BIRD_LANDMARK,
  NOTE_SEND_BUTTON_LANDMARK,
  NOTE_DIRECT_TAB_LANDMARK,
  NOTE_HAND_BY_ADMIN_LANDMARK,
  NOTE_PRACTICE_RECIPIENT_LANDMARK,
  NOTE_HAND_DIRECT_LANDMARK,
  INBOX_QUESTION_TAB_TO_OPEN_LANDMARK,
  INBOX_AI_TAB_TO_OPEN_LANDMARK,
  TOUR_MAIL_ROW_LANDMARK,
  TOUR_MAIL_OPEN_LANDMARK,
  TOUR_MAIL_CLOSE_OK_LANDMARK,
]
