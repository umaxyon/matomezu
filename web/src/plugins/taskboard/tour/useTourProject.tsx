// 使い方のツアーの間だけある、ツアー用のプロジェクト（data.ts のアクションが作った物）を読むフック
import type { z } from "zod"
import { NO_TOUR_DATA, useTourMade } from "../../base/ui"
import { TOUR_PROJECT_MAKE, TourProjectSchema } from "./data"

// 見せているツアーが作ったツアー用のプロジェクトの id（作っていなければ NO_TOUR_DATA）。
// 作っていれば、タスクボードはこのプロジェクトだけを出し、伝言を付けられる AI がいないと出ない［＋ チケット］も、見せるために出す
export function useTourProject(): string | typeof NO_TOUR_DATA {
  const made = useTourProjectMade()
  return made === NO_TOUR_DATA ? NO_TOUR_DATA : made.project
}

// 見せているツアーが作ったプロジェクトと、ツアーが見せるストーリーの id、チケットのツアーが開くスクリーン（作っていなければ NO_TOUR_DATA）
export function useTourProjectMade(): z.output<typeof TourProjectSchema> | typeof NO_TOUR_DATA {
  const made = TourProjectSchema.safeParse(useTourMade(TOUR_PROJECT_MAKE.id))
  return made.success ? made.data : NO_TOUR_DATA
}
