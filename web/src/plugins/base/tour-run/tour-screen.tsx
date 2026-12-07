// ツアーのスクリーン: ツアーのブックの中の場所は、始めたスクリーンに触らず、ツアーが開く一時スクリーンで見せる（開いたままにする枚数で数えず、裏のスクリーンを閉じない）。
// 終えて始めた場所に戻るなら閉じ、ここに留まるなら一時の印を外してふつうのスクリーンにする
import { useCallback } from "react"
import { NO_STAGE } from "../../../core/stage"
import { recentBookScreen, screenOfStage, stageIn, stageListOf, type WindowState } from "../../../core/window"
import { useReadPluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { useReadState, useStoreActions } from "../../../ui/store-context"
import { kit } from "../kit"
import { type BookSpot, useShowSpotAt } from "../stand/show-place"
import { sideOf, splitTour, type TourSpot } from "./spot"
import { NO_TOUR_SCREEN, NOTHING_TO_REOPEN, openedIn, type StartPlace, TOUR_RUN, type TourRun } from "./state"

// 見せているツアーの、ブックの中の場所 spot を、ツアーのスクリーンのステージに開いて見せ、中身が届いたらそのステージの id を then に渡す関数。
// ツアーのスクリーンが無ければ（初めて・ブラウザの戻る・進むや書庫の変わりで閉じた）開く。分けて見せるツアーなら、左右 2 つのステージにし、左に始めたステージで開いていた物を開く
// （ステージの無い所から始めたなら、いちばん最近カレントにしたブックスクリーンのカレントのステージで開いている物）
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
      let stages = tourStages(read().window, run.tourScreen)
      if (stages.length === 0) {
        const win = read().window
        const first = actions.openTransientStage()
        if (first === NO_STAGE) return
        stages = [first]
        if (splitTour(run.spots)) {
          const right = actions.splitStage(first)
          if (right !== NO_STAGE) stages = [first, right]
          const left = leftOf(run.from, win)
          if (left !== NOTHING_TO_REOPEN) actions.openToStage(left, first)
        }
        const tourScreen = screenOfStage(read().window, first)?.id ?? NO_TOUR_SCREEN
        update(was => (was && was.key === run.key ? { ...was, tourScreen } : was))
      }
      const stage = (stages.length > 1 && sideOf(spot) === "right" ? stages[1] : stages[0]) as string
      showAt(stage, spot, () => then(stage))
    },
    [actions, read, readRun, update, showAt],
  )
}

// 分けて見せるツアーの左に初めに開く物: 始めたステージで開いていた物。ステージの無い所から始めたなら、窓 win でいちばん最近カレントにしたブックスクリーンのカレントのステージで開いている物
function leftOf(from: StartPlace, win: WindowState) {
  if (from.stage !== NO_STAGE) return from.to
  const recent = recentBookScreen(win)
  return recent ? openedIn(win, recent.stages.current) : NOTHING_TO_REOPEN
}

// ツアーのスクリーン screen のステージの id（左から。窓に無いか、同じ id でも一時スクリーンでなければ空）
function tourStages(win: Parameters<typeof screenOfStage>[0], screen: string): readonly string[] {
  const s = win.screens.find(x => x.id === screen)
  return s?.transient ? stageListOf(s).map(st => st.id) : []
}

// ツアー run を終えたあとのツアーのスクリーンを始末する関数: back なら閉じて始める前の場所に戻り、そうでなければふつうのスクリーンにして残す
export function useLeaveTourScreen(): (run: TourRun, back: boolean) => void {
  const actions = useStoreActions()
  const goBack = useGoBack()
  return useCallback(
    (run, back) => {
      if (!back) {
        if (run.tourScreen !== NO_TOUR_SCREEN) actions.keepTransientScreen(run.tourScreen)
        return
      }
      closeTourScreen(actions, run)
      goBack(run.from)
    },
    [actions, goBack],
  )
}

// ツアー run のスクリーンを閉じる関数（開いていないか、同じ id でも一時スクリーンでなければ何もしない）
export function useCloseTourScreen(): (run: TourRun) => void {
  const actions = useStoreActions()
  return useCallback(run => closeTourScreen(actions, run), [actions])
}

function closeTourScreen(actions: { closeTransientScreen(at: string): void }, run: TourRun): void {
  if (run.tourScreen !== NO_TOUR_SCREEN) actions.closeTransientScreen(run.tourScreen)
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
