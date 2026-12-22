// 参加者の様子の見方: effort は、AI のフックが知らせた物だけ。モデルは、AI のフックが知らせた物（今のモデル）を、参加を頼んだときのモデル（参加者のレコード）より先に見る
import type { ParticipantLive } from "../../../store/state"
import type { Participant } from "."

// 画面に出す参加者のモデル。live はその参加者の様子（知らされていなければ undefined）
export const shownModel = (participant: Participant, live: ParticipantLive | undefined): string =>
  live?.model || participant.model

// effort が分からないか、effort の無いモデルのときの値（effort の名前はどんな文字列にもなるので、文字列でない定数）
export const NO_EFFORT: unique symbol = Symbol("no effort")

// モデル model と effort を 1 つの文に並べる（分からなければモデルだけ）
export const modelText = (model: string, effort: string | typeof NO_EFFORT): string =>
  effort === NO_EFFORT ? model : `${model} · ${effort}`

// 参加者の、画面に出すモデルと effort の文
export const shownModelText = (participant: Participant, live: ParticipantLive | undefined): string =>
  modelText(shownModel(participant, live), live?.effort || NO_EFFORT)
