// 見せているツアーの持ち方（窓のプラグイン状態。読み直すと消える）。フックは hooks.tsx、描くのは TourHost.tsx
import type { OpenTo } from "../../../store/actions"
import { kit } from "../kit"
import type { TourSpot } from "./spot"

// ツアーを始める前の場所: カレントスクリーン screen と、そのカレントのステージ stage（無ければ NO_STAGE）と、そこで開いていた物 to（無ければ null）
export interface StartPlace {
  screen: string
  stage: string
  to: OpenTo | null
}

// 見せているツアー: 始めた物が決めた名 key、スポットの並び spots、見せているスポット at、見たスポットの数 seen、始める前の場所 from
export interface TourRun {
  key: string
  spots: readonly TourSpot[]
  at: number
  seen: number
  from: StartPlace
}

export const NO_TOUR = null

export const TOUR_RUN = kit.definePluginStateOf<TourRun | typeof NO_TOUR>()({
  id: "tour-run",
  scope: "window",
  default: NO_TOUR,
})
