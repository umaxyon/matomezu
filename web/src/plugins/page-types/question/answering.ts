// クエスチョンの画面が答えを扱う関数: 選択肢を押したあと・書いたあとの答え
import type { Answer } from "./question"

// 答え answer で選択肢 option を押したあとの答え: 1 つ選ぶ問いは押した物だけにし、いくつも選ぶ問いは入り切りする（選んでいる物を押すと外す）
export function pressed(answer: Answer, option: string, pick: "one" | "many"): Answer | undefined {
  const was = answer.chosen ?? []
  const chosen = was.includes(option) ? was.filter(id => id !== option) : pick === "one" ? [option] : [...was, option]
  return tidy({ ...answer, chosen })
}

// 答え answer から、ページの今の選択肢 options に無い選択肢を外した物（問うた AI が選択肢を直したあと、残った答えを書けるようにする。options が無ければ選択を全部外す）
export function withoutGone(answer: Answer, options: readonly { id: string }[] | undefined): Answer {
  if (answer.chosen === undefined) return answer
  const chosen = answer.chosen.filter(id => options?.some(o => o.id === id) === true)
  return chosen.length === answer.chosen.length ? answer : (tidy({ ...answer, chosen }) ?? {})
}

// 書いた文を text にした答え
export const written = (answer: Answer, text: string): Answer | undefined => tidy({ ...answer, text })

// 添えた画像を images にした答え
export const withImages = (answer: Answer, images: readonly string[]): Answer | undefined =>
  tidy({ ...answer, images: [...images] })

// 答え answer に画像 added を足した答え（もう添えている物は重ねない）
export const imagesAdded = (answer: Answer, added: readonly string[]): Answer | undefined =>
  withImages(answer, [...(answer.images ?? []), ...added.filter(id => !answer.images?.includes(id))])

// 答え answer から画像 image を外した答え
export const imageRemoved = (answer: Answer, image: string): Answer | undefined =>
  withImages(
    answer,
    (answer.images ?? []).filter(i => i !== image),
  )

// 空の選択と空の文と画像の無いことを除いた答え（何も無ければ undefined。答えを消す）
function tidy(answer: Answer): Answer | undefined {
  const chosen = answer.chosen && answer.chosen.length > 0 ? answer.chosen : undefined
  const text = answer.text?.trim() ? answer.text : undefined
  const images = answer.images && answer.images.length > 0 ? answer.images : undefined
  if (!chosen && text === undefined && !images) return undefined
  return { ...(chosen ? { chosen } : {}), ...(text !== undefined ? { text } : {}), ...(images ? { images } : {}) }
}
