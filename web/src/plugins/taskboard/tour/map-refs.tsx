// ストーリーの地図の物に、使い方のツアー「ストーリーマップ」のランドマーク（map-landmarks.ts）を付ける ref。
// ツアー用のプロジェクトのストーリーの地図でだけ付け、ほかのプロジェクトの物では undefined。ストーリーの地図を出す・ストーリーを選ぶ準備は tour-refs.tsx
import { usePluginState } from "../../../plugin-api/ui"
import { NO_TOUR_DATA, useLandmarkRef } from "../../base/ui"
import { kit } from "../kit"
import { TOUR_STORY } from "./data"
import {
  STORY_BOARD_LANDMARK,
  STORY_CARD_LANDMARK,
  STORY_FINISH_LANDMARK,
  STORY_MAP_ZOOM_LANDMARK,
  STORY_NEW_LANDMARK,
  STORY_NUMBER_LANDMARK,
  STORY_PROGRESS_LANDMARK,
  STORY_PROMPT_LANDMARK,
  STORY_SIDE_LANDMARK,
} from "./map-landmarks"
import { useTourProjectMade } from "./useTourProject"

// プロジェクト project のストーリーの地図の ref と、ツアーが見せるストーリー: story はカードと矢印を指すストーリー、selected はツアーが選んでいるストーリー
export function useStoryMapTour(project: string) {
  const made = useTourProjectMade()
  const picked = usePluginState(kit, TOUR_STORY)
  const refs = {
    card: useLandmarkRef<HTMLDivElement>(STORY_CARD_LANDMARK.id),
    side: useLandmarkRef<HTMLElement>(STORY_SIDE_LANDMARK.id),
    number: useLandmarkRef<HTMLSpanElement>(STORY_NUMBER_LANDMARK.id),
    prompt: useLandmarkRef<HTMLButtonElement>(STORY_PROMPT_LANDMARK.id),
    board: useLandmarkRef<HTMLSpanElement>(STORY_BOARD_LANDMARK.id),
    progress: useLandmarkRef<HTMLDivElement>(STORY_PROGRESS_LANDMARK.id),
    finish: useLandmarkRef<HTMLSpanElement>(STORY_FINISH_LANDMARK.id),
    add: useLandmarkRef<HTMLButtonElement>(STORY_NEW_LANDMARK.id),
    zoom: useLandmarkRef<HTMLSpanElement>(STORY_MAP_ZOOM_LANDMARK.id),
  }
  if (made === NO_TOUR_DATA || made.project !== project) return undefined
  // ここに留まって終えたツアーの値が残っていることがあるので、今のツアーのストーリーのときだけ
  const selected = [made.story, made.finished].find(id => id === picked)
  return { ...refs, story: made.story, selected }
}
