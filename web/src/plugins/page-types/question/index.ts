// クエスチョンのプラグイン: クエスチョンのページのタイプと、そのプレゼンテーションと、利用者に問う question-ask。答えを貯めて送るのは base のアンサーシート
import { defineBuiltin } from "../../../plugin-api/builtin"
import { QUESTION_ASK } from "./ask"
import { kit } from "./kit"
import { QUESTION, QUESTION_PRESENTATION } from "./question"
import { TOUR_QUESTION_MAKE } from "./tour-question"

export const QUESTION_PLUGIN = defineBuiltin(
  kit.plugin({
    pageTypes: [QUESTION],
    presentations: [QUESTION_PRESENTATION],
    actions: [QUESTION_ASK, TOUR_QUESTION_MAKE],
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
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
