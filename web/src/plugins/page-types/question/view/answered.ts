// 問いに答えたか: 選択肢を 1 つ以上選んだか、文を書いたか
import { answerIn } from "../question"

export const answered = (value: unknown): boolean => {
  const answer = answerIn(value)
  return (answer.chosen?.length ?? 0) > 0 || !!answer.text
}
