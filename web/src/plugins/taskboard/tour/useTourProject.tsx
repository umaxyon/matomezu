// 使い方のツアーの間だけある、ツアー用のプロジェクト（data.ts・practice.ts のアクションが作った物）を読むフック
import type { z } from "zod"
import { NO_TOUR_DATA, useTourMade } from "../../base/ui"
import { TOUR_PROJECT_MAKE, TourProjectSchema } from "./data"
import { PracticeProjectSchema, TOUR_PRACTICE_PROJECT_MAKE } from "./practice"

// 見せているツアーが作ったツアー用のプロジェクトの id（作っていなければ NO_TOUR_DATA）。
// 作っていれば、タスクボードはこのプロジェクトだけを出し、伝言を付けられる AI がいないと出ない［＋ チケット］も、見せるために出す
export function useTourProject(): string | typeof NO_TOUR_DATA {
  const shown = useTourProjectMade()
  const practice = usePracticeProject()
  return shown === NO_TOUR_DATA ? practice : shown.project
}

// 見せているツアーが作った、練習用のプロジェクトの id（作っていなければ NO_TOUR_DATA）
export function usePracticeProject(): string | typeof NO_TOUR_DATA {
  const made = PracticeProjectSchema.safeParse(useTourMade(TOUR_PRACTICE_PROJECT_MAKE.id))
  return made.success ? made.data.project : NO_TOUR_DATA
}

// 見せているツアーが作ったプロジェクトと、ツアーが見せるストーリーの id、チケットのツアーが開くスクリーン（作っていなければ NO_TOUR_DATA。練習用のプロジェクトには無い）
export function useTourProjectMade(): z.output<typeof TourProjectSchema> | typeof NO_TOUR_DATA {
  const made = TourProjectSchema.safeParse(useTourMade(TOUR_PROJECT_MAKE.id))
  return made.success ? made.data : NO_TOUR_DATA
}
