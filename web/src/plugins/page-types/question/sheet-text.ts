// 回答シートが答えを受けない間の文: 相談の段ごとの文と、答えに画像を足せなかった訳
import { type AnswerSheet, consultStage, NO_ANSWER_SHEET, NO_CONSULT } from "../../base"
import { kit } from "./kit"

// 問うた AI に相談している間の、段ごとの文
export const STAGE_TEXT = {
  asked: kit.message("🐦 You asked the AI. You can answer when it answers"),
  seen: kit.message("🐦 The AI read it. You can answer when it answers"),
  talking: kit.message("🐦 You are talking with the AI in the console. You can answer when you are done"),
} as const

export const NOT_TOLD = "not-told" // 訳を知らせない

// 答えを受けないシート sheet（無くなっていれば NO_ANSWER_SHEET）に、画像を足せなかった訳。答えずに閉じたのは利用者なので、知らせない
export function whyNotAdded(sheet: AnswerSheet | typeof NO_ANSWER_SHEET) {
  if (sheet !== NO_ANSWER_SHEET && sheet.state === "cancelled") return NOT_TOLD
  if (sheet !== NO_ANSWER_SHEET && sheet.state === "withdrawn") return kit.message("Withdrawn by the AI")
  const stage = sheet === NO_ANSWER_SHEET ? NO_CONSULT : consultStage(sheet)
  return stage === NO_CONSULT ? kit.message("This question no longer takes answers") : STAGE_TEXT[stage]
}
