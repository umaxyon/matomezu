// ツアーを始めるフック。始めると窓に 1 つだけ出す（見せている間に始めれば、前のツアーは見たところまでで、途中でやめたとして終わり、
// そのスクリーンを閉じる。戻る先と、戻すときに戻す値は前のツアーのを継ぐ）。
// ツアー用データのあるツアーは、始めに窓の中だけの書き込みを始めて、データを作るアクションをまとめて行い、終えるとき（別のツアーを始めるときも）に、終わりを知らせる前に捨てる
import { useCallback } from "react"
import { isVisitor } from "../../../core/actor"
import {
  usePluginState,
  useReadPluginState,
  useResetPluginState,
  useSetPluginState,
} from "../../../ui/plugin-state-hooks"
import { useActor, useInstance, useMatomezuState, useReadState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useKeepWindow, useRestoreWindow } from "./kept-window"
import type { ShownSpot, TourSpot } from "./spot"
import {
  isSceneRun,
  NO_TOUR_SCREEN,
  type SceneRun,
  startPlaceOf,
  TOUR_RUN,
  type TourEndActionId,
  type TourEndArgs,
  type TourOutcome,
  type TourReport,
  type TourRun,
} from "./state"
import { makeTourData, NOT_PREPARED, type TourMade } from "./tour-data"
import { useCloseTourScreen, useLeaveTourScreen } from "./tour-screen"

// ツアーを始める関数: 名 key（見せているツアーを見分ける）と、スポットの並び spots と、終わりを知らせるアクション report（無ければ知らせない）。
// 今の場所を、戻る先として覚える
export function useStartTour(): (key: string, spots: readonly TourSpot[], report?: TourReport) => void {
  const start = useStartUsageTour()
  return useCallback((key, spots, report) => start(key, () => spots, report), [start])
}

const NOTHING_MADE: TourMade = {}

// 使い方のツアーを始める関数（useStartTour と同じ。スポットは絵を持て、ツアー用データを開ける。base の中だけで使う）。
// data を渡すと、窓の中だけの書き込みを始めて、ツアー用データを作るアクション data.actions を、並びの順に引数 { tour: data.tour, made: それまでに作った物 } で行い、
// 作った物から spotsOf がスポットの並びを決める。どれかが断られたら、書き込みを捨てて始めず、トーストで知らせる
export function useStartUsageTour(): (
  key: string,
  spotsOf: (made: TourMade) => readonly ShownSpot[],
  report?: TourReport,
  data?: { tour: string; actions: readonly string[] },
) => void {
  const stopShowing = useStopShowing()
  const prepare = usePrepareTour()
  const set = useSetPluginState(kit, TOUR_RUN)
  return useCallback(
    (key, spotsOf, report, data) => {
      if (!data && spotsOf(NOTHING_MADE).length === 0) return
      const begun = stopShowing()
      const made = data ? prepare(data.tour, data.actions) : NOTHING_MADE
      if (made === NOT_PREPARED) return
      set({
        ...begun,
        key,
        spots: spotsOf(made),
        at: 0,
        seen: 1,
        asking: false,
        tourScreen: NO_TOUR_SCREEN,
        ...(report ? { report } : {}),
        ...(data ? { made } : {}),
      })
    },
    [set, stopShowing, prepare],
  )
}

// ツアーの場面の並びを見せるツアーを始める関数: ツアー用データを作るアクション actions を行い、最初のツアーの場面の説明から見せる。断られたら始めない
export function useStartSceneTour(): (
  show: Pick<SceneRun, "key" | "tour" | "title" | "scenes" | "ending">,
  actions: readonly string[],
) => void {
  const stopShowing = useStopShowing()
  const prepare = usePrepareTour()
  const keepWindow = useKeepWindow()
  const set = useSetPluginState(kit, TOUR_RUN)
  return useCallback(
    (show, actions) => {
      const begun = stopShowing()
      const kept = keepWindow()
      const made = prepare(show.tour, actions)
      if (made === NOT_PREPARED) return
      set({
        ...begun,
        ...show,
        at: 0,
        phase: "explain",
        doneFrom: 0,
        asking: false,
        tourScreen: NO_TOUR_SCREEN,
        kept,
        made,
      })
    },
    [set, stopShowing, prepare, keepWindow],
  )
}

// 見せているツアーがあれば途中でやめたとして終え、次のツアーが継ぐ物（戻る先と、戻すときに戻す値）を返す関数。無ければ、今の場所を戻る先にする
function useStopShowing(): () => Pick<TourRun, "from" | "restores"> {
  const read = useReadState()
  const showing = useReadPluginState(kit, TOUR_RUN)
  const reset = useResetPluginState(kit, TOUR_RUN)
  const closeTourScreen = useCloseTourScreen()
  const restoreWindow = useRestoreWindow()
  const dropData = useDropTourData()
  const reportEnd = useReportTourEnd()
  return useCallback(() => {
    const was = showing()
    if (!was) return { from: startPlaceOf(read().window) }
    closeTourScreen(was)
    reset()
    dropData(was)
    if (isSceneRun(was)) restoreWindow(was.kept)
    reportEnd(was, "stopped")
    return { from: was.from, ...(was.restores ? { restores: was.restores } : {}) }
  }, [read, showing, reset, closeTourScreen, restoreWindow, dropData, reportEnd])
}

// 窓の中だけの書き込みを始めて、ツアー tour のツアー用データを作るアクション actions を行う関数。断られたら、書き込みを捨てて、トーストで知らせる
function usePrepareTour(): (tour: string, actions: readonly string[]) => TourMade | typeof NOT_PREPARED {
  const instance = useInstance()
  const { showToast } = useActions()
  return useCallback(
    (tour, actions) => {
      instance.startWindowOnly()
      const made = makeTourData(instance, actions, tour, NOTHING_MADE)
      if (made !== NOT_PREPARED) return made
      instance.dropWindowOnly()
      showToast({ kind: "warn", message: kit.message("Could not prepare the tour") })
      return NOT_PREPARED
    },
    [instance, showToast],
  )
}

// 見せているツアー run を終える関数: back なら始める前の場所に戻り、そうでなければここに留まる。終わり方 outcome を知らせるアクションは、
// ツアー用データを捨てたあとに、本物として行う。ツアーの場面を持つツアーは、利用者が押して変わった窓の物も戻す
export function useEndTour(): (run: TourRun, back: boolean, outcome: TourOutcome) => void {
  const reset = useResetPluginState(kit, TOUR_RUN)
  const leave = useLeaveTourScreen()
  const dropData = useDropTourData()
  const restoreWindow = useRestoreWindow()
  const reportEnd = useReportTourEnd()
  return useCallback(
    (run, back, outcome) => {
      reset()
      if (isSceneRun(run)) {
        dropData(run)
        restoreWindow(run.kept)
        leave(run, back)
      } else {
        leave(run, back)
        dropData(run)
      }
      reportEnd(run, outcome)
    },
    [reset, leave, dropData, restoreWindow, reportEnd],
  )
}

// ツアー run がツアー用データを作っていれば、窓の中だけの書き込みを捨てる関数（終わりを知らせるアクションは、これのあとに本物として行う）
function useDropTourData(): (run: TourRun) => void {
  const instance = useInstance()
  return useCallback(
    run => {
      if (run.made) instance.dropWindowOnly()
    },
    [instance],
  )
}

// ツアー用データを作っていないこと（useTourMade が返す）
export const NO_TOUR_DATA: unique symbol = Symbol("no tour data")

// 見せているツアーが始めるとき（ツアーの場面を持つツアーなら、ツアーの場面のあとにも）に行った、ツアー用データを作るアクション action が返した物（作っていなければ NO_TOUR_DATA）。
// ランドマークの準備が、ツアー用に作った物（チケットなど）を選んで見せるときに使う
export function useTourMade(action: string): unknown {
  const made = usePluginState(kit, TOUR_RUN)?.made
  return made && action in made ? made[action] : NO_TOUR_DATA
}

// この窓で行ったアクションが、常駐に送られず窓の中だけに残るか（変わると描き直す）: 窓の中だけの書き込みの間（ツアー用データのあるツアーを見せている間）と、ビジターの窓ではいつも true。
// 常駐に頼む物を、その間は出さないときに使う
export function useWindowOnlyWrites(): boolean {
  const started = useMatomezuState(s => s.windowOnly)
  return isVisitor(useActor()) || started
}

// ツアー run の終わりを、終わり方 outcome で知らせる関数（知らせるアクションが無ければ何もしない）
function useReportTourEnd(): (run: TourRun, outcome: TourOutcome) => void {
  const actions = useActions()
  return useCallback(
    (run, outcome) => {
      if (isSceneRun(run) || !run.report) return
      // perform の型は id の和と引数の形を結べないので、ここだけ終わりを知らせるアクションの形で呼ぶ（引数を受けるかは TourEndActionId が確かめている）
      const perform = actions.perform as (id: TourEndActionId, args: TourEndArgs, on: { record: string }) => unknown
      perform(run.report.action, { outcome, seen: run.seen }, { record: run.report.record })
    },
    [actions],
  )
}
