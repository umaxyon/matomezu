// 使い方のツアーの間だけある、ツアー用のプロジェクト（data.ts・practice.ts のアクションが作った物）を読むフック
import { NO_TOUR_DATA, useTourMade } from "../../base/ui"
import { TOUR_PROJECT_MAKE, TourProjectSchema } from "./data"
import { TOUR_PRACTICE_PROJECT_MAKE } from "./practice"

// 見せているツアーが作ったツアー用のプロジェクトの id（作っていなければ NO_TOUR_DATA）。
// 作っていれば、タスクボードはこのプロジェクトだけを出し、伝言を付けられる AI がいないと出ない［＋ チケット］も、見せるために出す
export function useTourProject(): string | typeof NO_TOUR_DATA {
  const shown = useTourMade(TOUR_PROJECT_MAKE.id)
  const practice = useTourMade(TOUR_PRACTICE_PROJECT_MAKE.id)
  const made = TourProjectSchema.safeParse(shown === NO_TOUR_DATA ? practice : shown)
  return made.success ? made.data.project : NO_TOUR_DATA
}
