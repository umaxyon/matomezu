// ツアーのスクリーン: ツアーのブックの中の場所は、始めたスクリーンに触らず、ツアーが開く一時スクリーンで見せる（開いたままにする枚数で数えず、裏のスクリーンを閉じない）。
// 終えて始めた場所に戻るなら閉じ、ここに留まるなら一時の印を外してふつうのスクリーンにする
import { useCallback } from "react"
import { NO_STAGE } from "../../../core/stage"
import { screenOfStage, stageIn, stageListOf } from "../../../core/window"
import { useReadPluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { useReadState, useStoreActions } from "../../../ui/store-context"
import { kit } from "../kit"
import { type BookSpot, useShowSpotAt } from "../stand/show-place"
import { sideOf, splitTour, type TourSpot } from "./spot"
import { NO_TOUR_SCREEN, NOTHING_TO_REOPEN, type StartPlace, TOUR_RUN, type TourRun } from "./state"

// 見せているツアーの、ブックの中の場所 spot を、ツアーのスクリーンのステージに開いて見せ、中身が届いたらそのステージの id を then に渡す関数。
// ツアーのスクリーンが無ければ（初めて・読み直しなどで閉じた）開く。分けて見せるツアーなら、左右 2 つのステージにし、左に始めたステージで開いていた物を開く
export function useShowTourSpot(): (spot: TourSpot & BookSpot, then: (stage: string) => void) => void {
  const actions = useStoreActions()
  const read = useReadState()
  const readRun = useReadPluginState(kit, TOUR_RUN)
  const update = useUpdatePluginState(kit, TOUR_RUN)
  const showAt = useShowSpotAt()
  return useCallback(
    (spot, then) => {
      const run = readRun()
      if (!run) return
      let stages = tourStages(read().window, run.screen)
      if (stages.length === 0) {
        const first = actions.openTransientStage()
        if (first === NO_STAGE) return
        stages = [first]
        if (splitTour(run.spots)) {
          const right = actions.splitStage(first)
          if (right !== NO_STAGE) stages = [first, right]
          if (run.from.to !== NOTHING_TO_REOPEN) actions.openToStage(run.from.to, first)
        }
        const screen = screenOfStage(read().window, first)?.id ?? NO_TOUR_SCREEN
        update(was => (was && was.key === run.key ? { ...was, screen } : was))
      }
      const stage = (stages.length > 1 && sideOf(spot) === "right" ? stages[1] : stages[0]) as string
      showAt(stage, spot, () => then(stage))
    },
    [actions, read, readRun, update, showAt],
  )
}

// ツアーのスクリーン screen のステージの id（左から。スクリーンが窓に無ければ空）
function tourStages(win: Parameters<typeof screenOfStage>[0], screen: string): readonly string[] {
  const s = win.screens.find(x => x.id === screen)
  return s ? stageListOf(s).map(st => st.id) : []
}

// ツアー run を終えたあとのツアーのスクリーンを始末する関数: back なら閉じて始める前の場所に戻り、そうでなければふつうのスクリーンにして残す
export function useLeaveTourScreen(): (run: TourRun, back: boolean) => void {
  const actions = useStoreActions()
  const goBack = useGoBack()
  return useCallback(
    (run, back) => {
      if (!back) {
        if (run.screen !== NO_TOUR_SCREEN) actions.keepScreen(run.screen)
        return
      }
      closeTourScreen(actions, run)
      goBack(run.from)
    },
    [actions, goBack],
  )
}

// ツアー run のスクリーンを閉じる（開いていなければ何もしない。窓に残す決まりで閉じられなければ、ふつうのスクリーンにして残す）
export function closeTourScreen(
  actions: { closeScreen(at: string): void; keepScreen(at: string): void },
  run: TourRun,
): void {
  if (run.screen === NO_TOUR_SCREEN) return
  actions.closeScreen(run.screen)
  actions.keepScreen(run.screen)
}

// 始める前の場所 from に戻る関数: 覚えたステージが窓に在ればそれを見せ（ツアーは始めたスクリーンに触らないので、開き直さない）、
// 無くなっていれば開いていた物を窓に出す。何も開いていなかったら、覚えたスクリーンが窓に在ればそれをカレントスクリーンにする
function useGoBack(): (from: StartPlace) => void {
  const actions = useStoreActions()
  const read = useReadState()
  return useCallback(
    from => {
      const win = read().window
      if (from.stage !== NO_STAGE && stageIn(win, from.stage) !== undefined) {
        actions.showStage(from.stage)
        return
      }
      if (from.to !== NOTHING_TO_REOPEN) {
        actions.openToStage(from.to, NO_STAGE)
        return
      }
      if (win.screens.some(s => s.id === from.screen)) actions.makeScreenCurrent(from.screen)
    },
    [actions, read],
  )
}
