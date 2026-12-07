// 見せているツアーの持ち方（窓のプラグイン状態。読み直すと消える）。フックは hooks.tsx、描くのは TourHost.tsx
import type { OpenTo } from "../../../store/actions"
import { kit } from "../kit"
import type { TourSpot } from "./spot"

// 始める前のステージが何も開いていなかった（ステージが無かった）
export const NOTHING_TO_REOPEN = "nothing"

// ツアーを始める前の場所: カレントスクリーン screen と、そのカレントのステージ stage（無ければ NO_STAGE）と、そこで開いていた物 to
export interface StartPlace {
  screen: string
  stage: string
  to: OpenTo | typeof NOTHING_TO_REOPEN
}

// ツアーの終わりを知らせるアクション: 終えたら、アクション action を、レコード record に、引数 { outcome, seen } で行う
// （outcome は終わり方: 最後まで見て終えた finished か、途中でやめた stopped。seen は見たスポットの数）。窓を読み直す・閉じたときは行わない
export interface TourReport {
  action: string
  record: string
}

// ツアーの終わり方: 最後まで見て終えた・途中でやめた
export type TourOutcome = "finished" | "stopped"

// 見せているツアー: 始めた物が決めた名 key、スポットの並び spots、見せているスポット at、見たスポットの数 seen、始める前の場所 from、
// 終わりを知らせるアクション report（無ければ知らせない）
export interface TourRun {
  key: string
  spots: readonly TourSpot[]
  at: number
  seen: number
  from: StartPlace
  report?: TourReport
}

export const NO_TOUR = null

export const TOUR_RUN = kit.definePluginStateOf<TourRun | typeof NO_TOUR>()({
  id: "tour-run",
  scope: "window",
  default: NO_TOUR,
})

// ツアー run で、スポット at を見せるようにした物（見たスポットの数は、見せたうちで一番先のスポットまで）
export const movedTo = (run: TourRun, at: number): TourRun => ({ ...run, at, seen: Math.max(run.seen, at + 1) })
