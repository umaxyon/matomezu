// 見せているツアーの持ち方（窓のプラグイン状態。読み直すと消える）。フックは hooks.tsx、描くのは TourHost.tsx
import { z } from "zod"
import type { ActionId } from "../../../core/catalog"
import type { ArgsOf } from "../../../core/perform"
import type { OpenTo } from "../../../store/actions"
import { kit } from "../kit"
import type { TourSpot } from "./spot"

// 始める前のステージが何も開いていなかった（ステージが無かった）
export const NOTHING_TO_REOPEN = "nothing"

// ツアーのスクリーンをまだ開いていない（閉じた）
export const NO_TOUR_SCREEN = "none"

// ツアーを始める前の場所: カレントスクリーン screen と、そのカレントのステージ stage（無ければ NO_STAGE）と、そこで開いていた物 to
export interface StartPlace {
  screen: string
  stage: string
  to: OpenTo | typeof NOTHING_TO_REOPEN
}

// ツアーの終わりを知らせるアクションが受ける引数（base が決める形）: 終わり方 outcome（最後まで見て終えた finished か、途中でやめた stopped）と、
// 見たスポットの数 seen
export const TourEndArgsSchema = z.strictObject({
  outcome: z.enum(["finished", "stopped"]),
  seen: z.number().int().min(1),
})
export type TourEndArgs = z.output<typeof TourEndArgsSchema>
export type TourOutcome = TourEndArgs["outcome"]

// 引数に TourEndArgs を受けるアクションの id（ほかを名指すと型が断る）
export type TourEndActionId = {
  [K in ActionId]: [TourEndArgs] extends [ArgsOf<K>] ? ([ArgsOf<K>] extends [TourEndArgs] ? K : never) : never
}[ActionId]

// ツアーの終わりを知らせるアクション: 終えたら、アクション action を、レコード record に、TourEndArgs で行う。窓を読み直す・閉じたときは行わない
export interface TourReport {
  action: TourEndActionId
  record: string
}

// 見せているツアー: 始めた物が決めた名 key、スポットの並び spots、見せているスポット at、見たスポットの数 seen、始める前の場所 from、
// 終わりを知らせるアクション report（無ければ知らせない）、「ツアーを終えますか？」と聞いている最中か asking、
// ブックの中の場所を見せる一時スクリーン tourScreen（最初にブックの中の場所を見せるときに開く。それまでは NO_TOUR_SCREEN）
export interface TourRun {
  key: string
  spots: readonly TourSpot[]
  at: number
  seen: number
  from: StartPlace
  report?: TourReport
  asking: boolean
  tourScreen: string
}

export const NO_TOUR = null

export const TOUR_RUN = kit.definePluginStateOf<TourRun | typeof NO_TOUR>()({
  id: "tour-run",
  scope: "window",
  default: NO_TOUR,
})

// ツアー run で、スポット at を見せるようにした物（見たスポットの数は、見せたうちで一番先のスポットまで）
export const movedTo = (run: TourRun, at: number): TourRun => ({ ...run, at, seen: Math.max(run.seen, at + 1) })

// 見せているスポットを by だけ前か後ろへ移したツアー（最初より前・最後より後へは動かない）
export const steppedBy = (run: TourRun, by: -1 | 1): TourRun =>
  movedTo(run, Math.min(Math.max(run.at + by, 0), run.spots.length - 1))
