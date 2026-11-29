// クエスチョンの画面が答えを扱う関数: 選択肢を押したあと・書いたあとの答え
import type { Answer } from "./question"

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
