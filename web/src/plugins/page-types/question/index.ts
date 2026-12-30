// クエスチョンのプラグイン: クエスチョンのページのタイプと、そのプレゼンテーションと、利用者に問う question-ask。答えを貯めて送るのは base のアンサーシート
import { defineBuiltin } from "../../../plugin-api/builtin"
import { QUESTION_ASK } from "./ask"
import { IMAGES_PUTTING } from "./images-putting"
import { kit } from "./kit"
import {
  type QUESTION_CHOICE_LANDMARK,
  QUESTION_LANDMARKS,
  type QUESTION_NEXT_LANDMARK,
  type QUESTION_SUBMIT_LANDMARK,
} from "./press-landmarks"
import { QUESTION, QUESTION_PRESENTATION } from "./question"
import { TOUR_QUESTION_MAKE } from "./tour-question"

export const QUESTION_PLUGIN = defineBuiltin(
  kit.plugin({
    pageTypes: [QUESTION],
    presentations: [QUESTION_PRESENTATION],
    actions: [QUESTION_ASK, TOUR_QUESTION_MAKE],
    enumValues: QUESTION_LANDMARKS,
    pluginStates: [IMAGES_PUTTING],
  }),
)

declare module "../../../core/catalog" {
  interface PageTypeTable {
    "@matomezu/question:question": typeof QUESTION
  }
  interface PresentationTable {
    "@matomezu/question:question": typeof QUESTION_PRESENTATION
  }
  interface ActionTable {
    "@matomezu/question:question-ask": typeof QUESTION_ASK
    "@matomezu/question:tour-question-make": typeof TOUR_QUESTION_MAKE
  }
  interface EnumValueTable {
    "@matomezu/question:question-choice-to-pick": typeof QUESTION_CHOICE_LANDMARK
    "@matomezu/question:question-next": typeof QUESTION_NEXT_LANDMARK
    "@matomezu/question:question-submit": typeof QUESTION_SUBMIT_LANDMARK
  }
  interface PluginStateTable {
    "@matomezu/question:images-putting": typeof IMAGES_PUTTING
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
