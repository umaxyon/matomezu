// 使い方のツアー「基本のチュートリアル」: AI に頼む・担当を付ける・問いに答える・完了を確かめるの 4 つのツアーの場面を、
// 練習用の AI とプロジェクトの上で、利用者に本当の画面で押させる。ツアーの場面のあいだの AI の仕事は、ツアー用データのアクションが行う。
// ほかのプラグインの定義（ランドマーク・アクション・画面）は id で名指す
import { TICKET_COMPLETE } from "../completion"
import { kit } from "../kit"
import { TICKET_UPDATE } from "../ticket"
import {
  TICKET_ADD_LANDMARK,
  TICKET_CARD_LANDMARK,
  TOUR_PRACTICE_PROJECT_MAKE,
  TOUR_PRACTICE_TICKET_ASSIGN,
  TOUR_PRACTICE_TICKET_MAKE,
} from "../tour"
import type { TUTORIAL_MESSAGES } from "./messages"

const TOUR_PICTURE = "@matomezu/base:tour-picture"
const view = "@matomezu/control-center:projects-area"
const NOTE_ADD = "@matomezu/base:note-add"
const MAILBOX = "@matomezu/control-center:mailbox-button"

const picture = (id: string, title: keyof typeof TUTORIAL_MESSAGES, aiDescription: string) =>
  kit.defineEnumValue({ id, enum: TOUR_PICTURE, title, aiDescription, data: {} })

export const ASK_PICTURE = picture(
  "tutorial-ask-picture",
  "Tutorial picture: ask",
  "A picture of the two ways to ask an AI for work: in the AI program, and with the button that adds a ticket.",
)
export const ASSIGN_PICTURE = picture(
  "tutorial-assign-picture",
  "Tutorial picture: assign",
  "A picture of a ticket handed to an AI and moved to the working lane.",
)
export const ANSWER_PICTURE = picture(
  "tutorial-answer-picture",
  "Tutorial picture: answer",
  "A picture of a question that came by mail, answered and submitted.",
)
export const CHECK_PICTURE = picture(
  "tutorial-check-picture",
  "Tutorial picture: check",
  "A picture of a mail that asks to close the work, and of the ticket in the done lane.",
)
export const END_PICTURE = picture(
  "tutorial-end-picture",
  "Tutorial picture: end",
  "A picture of the whole flow: ask, assign, then answer and check.",
)

export const TUTORIAL = kit.defineEnumValue({
  id: "tutorial",
  enum: "@matomezu/base:usage-tour",
  title: "Basic tutorial",
  aiDescription:
    "A tutorial of working with an AI, on a project and an AI made for practice: the user asks for work, assigns the ticket, answers a question, and closes the finished work on the real screens.",
  data: {
    order: 20,
    tourData: ["@matomezu/base:tour-ai-make", TOUR_PRACTICE_PROJECT_MAKE.id],
    scenes: [
      {
        step: kit.message("Tutorial: ask"),
        title: kit.message("Tutorial: ask title"),
        text: kit.message("Tutorial: ask text"),
        picture: ASK_PICTURE.id,
        view,
        presses: [
          { landmarks: [TICKET_ADD_LANDMARK.id], text: kit.message("Tutorial: press add") },
          { landmarks: ["@matomezu/base:note-send"], text: kit.message("Tutorial: press send") },
        ],
        ends: [NOTE_ADD],
        after: [TOUR_PRACTICE_TICKET_MAKE.id],
        result: {
          title: kit.message("Tutorial: asked title"),
          text: kit.message("Tutorial: asked text"),
          landmark: TICKET_CARD_LANDMARK.id,
          view,
        },
      },
      {
        step: kit.message("Tutorial: assign"),
        title: kit.message("Tutorial: assign title"),
        text: kit.message("Tutorial: assign text"),
        picture: ASSIGN_PICTURE.id,
        view,
        presses: [
          { landmarks: [TICKET_CARD_LANDMARK.id], text: kit.message("Tutorial: press card") },
          { landmarks: ["@matomezu/base:tool-switch-to-bird"], text: kit.message("Tutorial: press bird tool") },
          {
            landmarks: ["@matomezu/base:note-hand-by-admin", "@matomezu/base:note-direct-tab"],
            text: kit.message("Tutorial: press way"),
          },
          { landmarks: ["@matomezu/base:note-practice-recipient"], text: kit.message("Tutorial: press recipient") },
          { landmarks: ["@matomezu/base:note-hand-direct"], text: kit.message("Tutorial: press hand") },
        ],
        ends: [NOTE_ADD, TICKET_UPDATE.id],
        after: [
          TOUR_PRACTICE_TICKET_ASSIGN.id,
          "@matomezu/question:tour-question-make",
          "@matomezu/base:tour-answer-sheet-open",
        ],
        result: {
          title: kit.message("Tutorial: assigned title"),
          text: kit.message("Tutorial: assigned text"),
          landmark: TICKET_CARD_LANDMARK.id,
          view,
        },
      },
      {
        step: kit.message("Tutorial: answer"),
        title: kit.message("Tutorial: answer title"),
        text: kit.message("Tutorial: answer text"),
        picture: ANSWER_PICTURE.id,
        presses: [
          { landmarks: [MAILBOX], text: kit.message("Tutorial: press mailbox") },
          {
            landmarks: ["@matomezu/base:inbox-question-tab-to-open"],
            text: kit.message("Tutorial: press question tab"),
          },
          { landmarks: ["@matomezu/base:tour-mail-row"], text: kit.message("Tutorial: press mail") },
          { landmarks: ["@matomezu/base:tour-mail-open"], text: kit.message("Tutorial: press open") },
          { landmarks: ["@matomezu/question:question-choice-to-pick"], text: kit.message("Tutorial: press choice") },
          { landmarks: ["@matomezu/question:question-next"], text: kit.message("Tutorial: press next") },
          { landmarks: ["@matomezu/question:question-submit"], text: kit.message("Tutorial: press submit") },
        ],
        ends: ["@matomezu/base:tour-answer-sheet-submit"],
        after: ["@matomezu/base:tour-close-request-open"],
        result: {
          title: kit.message("Tutorial: answered title"),
          text: kit.message("Tutorial: answered text"),
          view,
        },
      },
      {
        step: kit.message("Tutorial: check"),
        title: kit.message("Tutorial: check title"),
        text: kit.message("Tutorial: check text"),
        picture: CHECK_PICTURE.id,
        presses: [
          { landmarks: [MAILBOX], text: kit.message("Tutorial: press mailbox") },
          { landmarks: ["@matomezu/base:inbox-ai-tab-to-open"], text: kit.message("Tutorial: press AI tab") },
          { landmarks: ["@matomezu/base:tour-mail-row"], text: kit.message("Tutorial: press mail") },
          { landmarks: ["@matomezu/base:tour-mail-close-ok"], text: kit.message("Tutorial: press close") },
        ],
        ends: [TICKET_COMPLETE.id],
        result: {
          title: kit.message("Tutorial: checked title"),
          text: kit.message("Tutorial: checked text"),
          landmark: TICKET_CARD_LANDMARK.id,
          view,
        },
      },
    ],
    ending: {
      title: kit.message("Tutorial: end title"),
      text: kit.message("Tutorial: end text"),
      picture: END_PICTURE.id,
    },
  },
})

export const TUTORIAL_VALUES = [ASK_PICTURE, ASSIGN_PICTURE, ANSWER_PICTURE, CHECK_PICTURE, END_PICTURE, TUTORIAL]
