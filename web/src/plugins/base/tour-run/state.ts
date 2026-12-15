// 見せているツアーの持ち方（窓のプラグイン状態。読み直すと消える）。フックは hooks.tsx、描くのは TourHost.tsx
import { z } from "zod"
import type { ActionId, ToolId } from "../../../core/catalog"
import type { ArgsOf } from "../../../core/perform"
import { NO_STAGE, NOTHING_OPENED, openedEntry } from "../../../core/stage"
import { currentScreen, currentStageOf, stageIn, type WindowState } from "../../../core/window"
import type { OpenTo } from "../../../store/actions"
import type { PluginPlace } from "../../../store/plugin-state"
import { kit } from "../kit"
import type { ScenePhase, ShownEnding, ShownScene } from "./scenes"
import type { ShownSpot } from "./spot"
import type { TourMade } from "./tour-data"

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

// ツアーのスポットが画面を出すために値を入れた宣言の、前の値: スクリーン screen の、宣言 state の値 value（無かったなら undefined）と、ツアーが最後に入れた値 put。
// 終えて戻るときに、今の値が put のままなら value に戻す（tour-screen.tsx）
export interface ViewRestore {
  screen: string
  state: string
  value: unknown
  put: unknown
}

// ツアーの場面を持つツアーの間に利用者が押して変わる、窓の物の始める前の様子（kept-window.tsx が覚え、終えたら戻す）:
// 開いていたスクリーン screens と、そこで開いていた物、道具 tools、プラグイン状態 states（場所 at の、宣言 id の値 value。無かったなら undefined）
export interface KeptWindow {
  screens: readonly { id: string; to: OpenTo | typeof NOTHING_TO_REOPEN }[]
  tools: readonly { at: string; tool: ToolId }[]
  states: readonly { id: string; at: PluginPlace; value: unknown }[]
}

// どのツアーも持つ物: 始めた物が決めた名 key、始める前の場所 from、「ツアーを終えますか？」と聞いている最中か asking、
// ブックの中の場所か、ツアー用データを見せるスクリーンを見せる一時スクリーン tourScreen（最初にそれを見せるときに開く。それまでは NO_TOUR_SCREEN）、
// 画面を出すために値を入れた宣言の前の値 restores（無ければ入れていない）、
// ツアー用データを作ったアクションの id → そのアクションが返した物 made（ツアー用データを作ったツアーだけが持つ。窓の中だけの書き込みで作り、終えると捨てる。
// 持つツアーは、ここに留まって終えられない）
interface RunBase {
  key: string
  from: StartPlace
  asking: boolean
  tourScreen: string
  restores?: readonly ViewRestore[]
  made?: TourMade
}

// スポットの並びを見せているツアー: スポットの並び spots、見せているスポット at、見たスポットの数 seen、終わりを知らせるアクション report（無ければ知らせない）
export interface SpotRun extends RunBase {
  spots: readonly ShownSpot[]
  at: number
  seen: number
  report?: TourReport
}

// ツアーの場面の並びを見せているツアー: 使い方のツアーの値の id tour と題 title、ツアーの場面の並び scenes と最後の説明 ending、見せているツアーの場面 at（ツアーの場面の数と同じなら最後の説明）と
// その段 phase、押す段を始めたときまでに行ったアクションの数 doneFrom（それよりあとの物だけで、ツアーの場面が終わったかを見る）、始める前の窓 kept
export interface SceneRun extends RunBase {
  tour: string
  title: string
  scenes: readonly ShownScene[]
  ending: ShownEnding
  at: number
  phase: ScenePhase
  doneFrom: number
  kept: KeptWindow
  made: TourMade
}

export type TourRun = SpotRun | SceneRun

export const isSceneRun = (run: TourRun): run is SceneRun => "scenes" in run

export const NO_TOUR = null

export const TOUR_RUN = kit.definePluginStateOf<TourRun | typeof NO_TOUR>()({
  id: "tour-run",
  scope: "window",
  default: NO_TOUR,
})

// ツアー run で、スポット at を見せるようにした物（見たスポットの数は、見せたうちで一番先のスポットまで）
export const movedTo = (run: SpotRun, at: number): SpotRun => ({ ...run, at, seen: Math.max(run.seen, at + 1) })

// 見せているスポットを by だけ前か後ろへ移したツアー（最初より前・最後より後へは動かない）
export const steppedBy = (run: SpotRun, by: -1 | 1): SpotRun =>
  movedTo(run, Math.min(Math.max(run.at + by, 0), run.spots.length - 1))

// 窓 win の今の場所（カレントスクリーンと、そのカレントのステージと、そこで開いている物）
export function startPlaceOf(win: WindowState): StartPlace {
  const screen = currentScreen(win)
  const stage = currentStageOf(screen)
  return { screen: screen.id, stage, to: openedIn(win, stage) }
}

// 窓 win のステージ stage で開いている物（無い・何も開いていないステージなら NOTHING_TO_REOPEN）
export function openedIn(win: WindowState, stage: string): OpenTo | typeof NOTHING_TO_REOPEN {
  const opened = stage === NO_STAGE ? undefined : stageIn(win, stage)?.opened
  const entry = openedEntry(opened)
  if (!entry) return NOTHING_TO_REOPEN
  const page = opened !== undefined && opened !== NOTHING_OPENED && opened.kind === "page" ? opened.page : undefined
  if (entry.kind === "book") return { to: "book", book: entry.id, ...(page ? { page } : {}) }
  if (entry.kind === "binder") return { to: "binder", binder: entry.id, ...(page ? { page } : {}) }
  return { to: "page", page: entry.id }
}
