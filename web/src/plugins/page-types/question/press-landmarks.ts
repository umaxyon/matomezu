// ツアーの場面を持つツアーが利用者に押させる、アンサーシートの物のランドマーク。描くビューが、押してよい間だけ付ける（付くときは aiDescription）
import { kit } from "./kit"

const LANDMARK = "@matomezu/base:landmark"

export const QUESTION_CHOICE_LANDMARK = kit.defineEnumValue({
  id: "question-choice-to-pick",
  enum: LANDMARK,
  title: "Pick a choice",
  aiDescription: "Each choice of the shown question, only while the question has no answer yet.",
  data: {},
})

export const QUESTION_NEXT_LANDMARK = kit.defineEnumValue({
  id: "question-next",
  enum: LANDMARK,
  title: "Go on from the question",
  aiDescription: "The button that goes on from the shown question, only once the question has an answer.",
  data: {},
})

export const QUESTION_SUBMIT_LANDMARK = kit.defineEnumValue({
  id: "question-submit",
  enum: LANDMARK,
  title: "Submit the answers",
  aiDescription: "The button that submits the answers, after the answers are checked.",
  data: {},
})

export const QUESTION_LANDMARKS = [QUESTION_CHOICE_LANDMARK, QUESTION_NEXT_LANDMARK, QUESTION_SUBMIT_LANDMARK]
