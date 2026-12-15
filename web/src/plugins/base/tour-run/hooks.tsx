// ツアーを始めるフック。始めると窓に 1 つだけ出す（見せている間に始めれば、前のツアーは見たところまでで、途中でやめたとして終わり、
// そのスクリーンを閉じる。戻る先と、戻すときに戻す値は前のツアーのを継ぐ）。
// ツアー用データのあるツアーは、始めに窓の中だけの書き込みを始めて、データを作るアクションをまとめて行い、終えるとき（別のツアーを始めるときも）に、終わりを知らせる前に捨てる
import { useCallback } from "react"
import { isVisitor } from "../../../core/actor"
import { usePluginState, useReadPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useActor, useInstance, useMatomezuState, useReadState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import type { ShownSpot, TourSpot } from "./spot"
import {
  NO_TOUR,
  NO_TOUR_SCREEN,
  startPlaceOf,
  TOUR_RUN,
  type TourEndActionId,
  type TourEndArgs,
  type TourOutcome,
  type TourReport,
  type TourRun,
} from "./state"
import { useCloseTourScreen } from "./tour-screen"

// ツアーを始める関数: 名 key（見せているツアーを見分ける）と、スポットの並び spots と、終わりを知らせるアクション report（無ければ知らせない）。
// 今の場所を、戻る先として覚える
export function useStartTour(): (key: string, spots: readonly TourSpot[], report?: TourReport) => void {
  const start = useStartUsageTour()
  return useCallback((key, spots, report) => start(key, () => spots, report), [start])
}

// ツアー用データを作るアクションの id → そのアクションが返した物（ツアー用データを作らないツアーでは、何も無い）
export type TourMade = Readonly<Record<string, unknown>>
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
  const { showToast } = useActions()
  const instance = useInstance()
  const endMade = useDropTourData()
  const read = useReadState()
  const closeTourScreen = useCloseTourScreen()
  const set = useSetPluginState(kit, TOUR_RUN)
  const showing = useReadPluginState(kit, TOUR_RUN)
  const reportEnd = useReportTourEnd()
  return useCallback(
    (key, spotsOf, report, data) => {
      if (!data && spotsOf(NOTHING_MADE).length === 0) return
      const was = showing()
      if (was) {
        closeTourScreen(was)
        endMade(was)
        reportEnd(was, "stopped")
      }
      const from = was ? was.from : startPlaceOf(read().window)
      let made: TourMade = NOTHING_MADE
      if (data) {
        instance.startWindowOnly()
        const perform = instance.actions.performById
        for (const action of data.actions) {
          const done = perform(action, { tour: data.tour, made }, undefined)
          if (done.ok && !("confirmed" in done)) {
            made = { ...made, [action]: done.result }
            continue
          }
          instance.dropWindowOnly()
          if (was) set(NO_TOUR)
          showToast({ kind: "warn", message: kit.message("Could not prepare the tour") })
          return
        }
      }
      set({
        key,
        spots: spotsOf(made),
        at: 0,
        seen: 1,
        asking: false,
        tourScreen: NO_TOUR_SCREEN,
        from,
        ...(was?.restores ? { restores: was.restores } : {}),
        ...(report ? { report } : {}),
        ...(data ? { made } : {}),
      })
    },
    [read, closeTourScreen, set, showing, reportEnd, endMade, instance, showToast],
  )
}

// ツアー run がツアー用データを作っていれば、窓の中だけの書き込みを捨てる関数（終わりを知らせるアクションは、これのあとに本物として行う）
export function useDropTourData(): (run: TourRun) => void {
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

// 見せているツアーが始めるときに行った、ツアー用データを作るアクション action が返した物（作っていなければ NO_TOUR_DATA）。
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
export function useReportTourEnd(): (run: TourRun, outcome: TourOutcome) => void {
  const actions = useActions()
  return useCallback(
    (run, outcome) => {
      if (!run.report) return
      // perform の型は id の和と引数の形を結べないので、ここだけ終わりを知らせるアクションの形で呼ぶ（引数を受けるかは TourEndActionId が確かめている）
      const perform = actions.perform as (id: TourEndActionId, args: TourEndArgs, on: { record: string }) => unknown
      perform(run.report.action, { outcome, seen: run.seen }, { record: run.report.record })
    },
    [actions],
  )
}
