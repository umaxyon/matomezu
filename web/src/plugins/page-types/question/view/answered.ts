// 問いに答えたか: 選択肢を 1 つ以上選んだか、文を書いたか、画像を添えたか。選び直す問いか: 選んでいた選択肢が、問うた AI の直しで無くなった
import type { ItemPage } from "../../../../plugin-api"
import { withoutGone } from "../answering"
import { answerIn, choicesOf } from "../question"

export const answered = (value: unknown): boolean => {
  const answer = answerIn(value)
  return (answer.chosen?.length ?? 0) > 0 || !!answer.text || (answer.images?.length ?? 0) > 0
}

// ページ page の答え value で選んでいた選択肢のどれかが、今の選択肢に無いか
export const pickAgain = (page: ItemPage, value: unknown): boolean => {
  const answer = answerIn(value)
  return withoutGone(answer, choicesOf(page)?.options) !== answer
}
