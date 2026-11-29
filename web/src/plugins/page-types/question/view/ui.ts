// クエスチョンのビュー: 問いを上から順に描き、答えをアンサーシートに貯める（QuestionView.tsx）。印刷はしない
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { QuestionView } from "./QuestionView"

export const QUESTION_VIEW = { view: QuestionView } as const satisfies PresentationViewDef
