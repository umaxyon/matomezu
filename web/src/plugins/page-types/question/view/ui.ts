// クエスチョンのビュー: 問いを上から順に描き、答えをアンサーシートに貯める（QuestionView.tsx）。印刷はしない。右クリックでメニュー（question-context）を開く。
// ページ 1 枚と答えを縮めて描くビュー（base が拡張ポイントに書き足した answerView。QuestionAnswer.tsx）は、チケットスクリーンの右の枠と控えのダイアログが並べる
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { QUESTION_CONTEXT } from "../question"
import { QuestionAnswer } from "./QuestionAnswer"
import { QuestionView } from "./QuestionView"

export const QUESTION_VIEW = {
  view: QuestionView,
  contextMenus: [QUESTION_CONTEXT],
  answerView: QuestionAnswer,
} as const satisfies PresentationViewDef
