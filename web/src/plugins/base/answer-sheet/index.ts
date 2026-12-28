// アンサーシート: クエスチョン（答えの形を書いたページのタイプのバインダ。AI が書く）に、利用者が答えを貯める入れ物。1 回問うごとに 1 件で、サブミットすると問うたワークルームへ答えが届く。
// 開く answer-sheet-open（AI）・答える answer-sheet-answer（利用者）・サブミットかキャンセル answer-sheet-settle（利用者）・
// 取り下げる answer-sheet-withdraw（問うた AI。利用者が答え始める前だけ）。答えている間のクエスチョンは、認可ステップ answering-binder が守る。
// クエスチョンのページは AI だけが書く（利用者は作れず、名前・中身も変えられない。置き場所だけ動かせる）。答えの形を書いたタイプは AI 書きのタイプ（pages/ai-written.ts）で、
// 作る・中身を変えるは認可ステップ ai-written が、名前を変える・1 枚だけ消すは question-by-ai が守る（answering-binder と question-by-ai は permission.ts）

export { ANSWER_SHEET_ANSWER } from "./answer"
export {
  ANSWER_SHEET_CONSULT_ANSWER,
  ANSWER_SHEET_CONSULT_STOP,
  type ConsultCopy,
  consultCopyOf,
  FOLLOW_CONSULT_ASK,
  FOLLOW_CONSULT_SEEN,
  NOT_CONSULT_ANNOTATION,
} from "./consult"
export { RECEIPT_DIALOG } from "./dialogs"
export {
  ANSWER_SHEET_OPEN,
  ANSWER_SHEET_WITHDRAW,
  answerSheetOpened,
  answerSheetOpenReadsSubjects,
  type OpenedSheet,
} from "./open"
export {
  ANSWERING_BINDER,
  ASKS_DELIVERY_REVIEW_CHECK,
  CONSULT_MARK,
  QUESTION_BY_AI,
  SHEET_OPENED_BY_ASKER,
} from "./permission"
export { isQuestionType, NO_ANSWER, NO_PROBLEM, QUESTION_TYPES } from "./question"
export { INBOX_QUESTION, QUESTION_MAIL } from "./question-mail"
export {
  ANSWER_RECEIPT,
  type AnswerReceipt,
  type AnswerReceiptRow,
  type AskedState,
  askedPages,
  askedStateOf,
  isAnswerReceipt,
  latestReceipt,
  latestSheet,
  NO_ANSWER_RECEIPT,
  NO_ANSWER_SHEET,
  NO_ASKED_PAGES,
  type SheetOrReceipt,
} from "./receipt"
export { ANSWER_SHEET_SETTLE } from "./settle"
export {
  ANSWER_SHEET,
  type AnswerSheet,
  type ConsultStage,
  consultStage,
  NO_CONSULT,
  type SheetConsult,
  type SheetReply,
  sheetTakesAnswers,
} from "./sheet"
export { SUBMITTED_SHOWN } from "./submitted"
export { TOUR_ANSWER_SHEET_OPEN, TOUR_ANSWER_SHEET_SUBMIT } from "./tour"
