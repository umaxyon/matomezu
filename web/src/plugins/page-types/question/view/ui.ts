// クエスチョンのビュー: 問いを上から順に描き、答えをアンサーシートに貯める（QuestionView.tsx）。印刷はしない。右クリックでメニュー（question-context）を開く。
// ページ 1 枚と答えを縮めて描くビュー（taskboard が拡張ポイントに書き足した answer-view。QuestionAnswer.tsx）は、チケットスクリーンの右の枠が並べる
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { QUESTION_CONTEXT } from "../question"
import { QuestionAnswer } from "./QuestionAnswer"
import { QuestionView } from "./QuestionView"

export const QUESTION_VIEW = {
  view: QuestionView,
  contextMenus: [QUESTION_CONTEXT],
  "@matomezu/taskboard:answer-view": QuestionAnswer,
} as const satisfies PresentationViewDef
