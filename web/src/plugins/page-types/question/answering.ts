// クエスチョンの画面が答えを扱う関数: クエスチョンのアンサーシートのうち見せる物と、選択肢を押したあとの答え
import type { RecordOf } from "../../../plugin-api"
import type { Answer } from "./question"

// base のアンサーシート（クエスチョンに答えを貯める物）の種類
export const ANSWER_SHEET = "@matomezu/base:answer-sheet"
export type AnswerSheet = RecordOf<typeof ANSWER_SHEET>

// 見せるシートが無いとき
export const NO_SHEET = "no-sheet"

// クエスチョンのアンサーシートのうち、画面に見せる物: 一番あとに開いた物（決着したシートも残すので、問い直すたびに増える）
export function shownSheet(sheets: readonly AnswerSheet[]): AnswerSheet | typeof NO_SHEET {
  let shown: AnswerSheet | typeof NO_SHEET = NO_SHEET
  for (const sheet of sheets) if (shown === NO_SHEET || sheet.openedAt >= shown.openedAt) shown = sheet
  return shown
}

// 答え answer で選択肢 option を押したあとの答え: 1 つ選ぶ問いは押した物だけにし、いくつも選ぶ問いは入り切りする（選んでいる物を押すと外す）
export function pressed(answer: Answer, option: string, pick: "one" | "many"): Answer | undefined {
  const was = answer.chosen ?? []
  const chosen = was.includes(option) ? was.filter(id => id !== option) : pick === "one" ? [option] : [...was, option]
  return tidy({ ...answer, chosen })
}

// 書いた文を text にした答え
export const written = (answer: Answer, text: string): Answer | undefined => tidy({ ...answer, text })

// 空の選択と空の文を除いた答え（何も無ければ undefined。答えを消す）
export function tidy(answer: Answer): Answer | undefined {
  const chosen = answer.chosen && answer.chosen.length > 0 ? answer.chosen : undefined
  const text = answer.text?.trim() ? answer.text : undefined
  if (!chosen && text === undefined) return undefined
  return { ...(chosen ? { chosen } : {}), ...(text !== undefined ? { text } : {}) }
}
