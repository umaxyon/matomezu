// ツアーを始めるフック。始めると窓に 1 つだけ出す（見せている間に始めれば、前のツアーは見たところまでで、途中でやめたとして終わり、
// そのスクリーンを閉じる。戻る先と、戻すときに戻す値は前のツアーのを継ぐ）
import { useCallback } from "react"
import { useReadPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useReadState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import type { ShownSpot, TourSpot } from "./spot"
import {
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
  return useStartUsageTour()
}

// 使い方のツアーを始める関数（useStartTour と同じ。スポットは絵を持てる。base の中だけで使う）
export function useStartUsageTour(): (key: string, spots: readonly ShownSpot[], report?: TourReport) => void {
  const read = useReadState()
  const closeTourScreen = useCloseTourScreen()
  const set = useSetPluginState(kit, TOUR_RUN)
  const showing = useReadPluginState(kit, TOUR_RUN)
  const reportEnd = useReportTourEnd()
  return useCallback(
    (key, spots, report) => {
      if (spots.length === 0) return
      const was = showing()
      if (was) {
        reportEnd(was, "stopped")
        closeTourScreen(was)
      }
      set({
        key,
        spots,
        at: 0,
        seen: 1,
        asking: false,
        tourScreen: NO_TOUR_SCREEN,
        from: was ? was.from : startPlaceOf(read().window),
        ...(was?.restores ? { restores: was.restores } : {}),
        ...(report ? { report } : {}),
      })
    },
    [read, closeTourScreen, set, showing, reportEnd],
  )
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
