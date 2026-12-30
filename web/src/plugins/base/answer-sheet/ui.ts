// アンサーシートの見た目のウィジェット: クエスチョン郵便の、受信トレイの行の印（スロット mail-mark）。問うた 1 回の問いと答えの並び（AskedAnswers）も出す
export { AskedAnswers, ReceiptAnswers } from "./AskedAnswers"
export { useReadAnswerSheet } from "./hooks"
export { useSubmitAnswers } from "./SubmittedLayer"

import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { defineMailActions, defineMailMark } from "../mail/ui"
import { BOOK_LAYERS } from "../stage/slots"
import { RECEIPT_DIALOG } from "./dialogs"
import { QuestionMailActions } from "./QuestionMailActions"
import { QuestionMailMark } from "./QuestionMailMark"
import { QUESTION_MAIL } from "./question-mail"
import { ReceiptDialog } from "./ReceiptDialog"
import { SubmittedLayer } from "./SubmittedLayer"

export const QUESTION_MAIL_MARK = defineMailMark({
  id: kit.name("question-mail-mark"),
  mail: QUESTION_MAIL.id,
  view: QuestionMailMark,
})

// サブミットした直後に、そのステージを覆って ✓ を出すレイヤー
export const SUBMITTED_LAYER = defineWidget({
  id: kit.name("submitted-layer"),
  slots: [BOOK_LAYERS],
  view: SubmittedLayer,
})

// クエスチョン郵便の、サブミットしたあとの見返すボタン
export const QUESTION_MAIL_ACTIONS = defineMailActions({
  id: kit.name("question-mail-actions"),
  mail: QUESTION_MAIL.id,
  view: QuestionMailActions,
})

export const ANSWER_SHEET_DIALOG_VIEWS = { [RECEIPT_DIALOG.id]: ReceiptDialog }
