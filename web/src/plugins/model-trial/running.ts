// この窓が進めている試験（始めた窓が持つ。窓を読み直すと消え、その試験は中断になる）と、この窓が進めて点が付かずに終わった試験の訳（次に試験を始めるまで見せる）
import { kit } from "./kit"
import type { Interruption } from "./trial"

// 画面に見せる訳: 利用者がやめたときは分かっているので見せず、窓が閉じたときは持っていた窓が無い
export type ShownInterruption = Exclude<Interruption, "stopped" | "window-closed">
export const isShown = (interrupted: Interruption | undefined): interrupted is ShownInterruption =>
  interrupted !== undefined && interrupted !== "stopped" && interrupted !== "window-closed"

// 点が付かずに終わった試験 1 つ
export interface Unscored {
  readonly trial: string
  readonly name: string // 受けていた AI のワークルームの名前
  readonly project: string | undefined // ワークフローの試験なら、文を試したプロジェクト
  readonly interrupted: ShownInterruption
}

export interface RunningTrials {
  readonly trials: readonly string[]
  readonly unscored: readonly Unscored[]
}
export const NOTHING_RUN: RunningTrials = { trials: [], unscored: [] }

export const RUNNING = kit.definePluginStateOf<RunningTrials>()({
  id: "running",
  scope: "window",
})
