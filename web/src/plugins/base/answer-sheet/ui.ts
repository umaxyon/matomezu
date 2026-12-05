// アンサーシートの見た目のウィジェット: クエスチョン郵便の、受信トレイの行の印（スロット mail-mark）。問うた 1 回の問いと答えの並び（AskedAnswers）も出す
export { AskedAnswers } from "./AskedAnswers"

import { kit } from "../kit"
import { defineMailMark } from "../mail/ui"
import { QuestionMailMark } from "./QuestionMailMark"
import { QUESTION_MAIL } from "./question-mail"

export const QUESTION_MAIL_MARK = defineMailMark({
  id: kit.name("question-mail-mark"),
  mail: QUESTION_MAIL.id,
  view: QuestionMailMark,
})
