// ツアーのスクリーン: ツアーのブックの中の場所と、ツアー用データを見せるスクリーンは、始めたスクリーンに触らず、ツアーが開く一時スクリーンで見せる（開いたままにする枚数で数えず、裏のスクリーンを閉じない）。
// 終えて始めた場所に戻るなら閉じ、ここに留まるなら一時の印を外してふつうのスクリーンにする
// スポットが見せる画面（スポットの view: スクリーンの定義の id か、スクリーンが中に描くと名乗った画面の id）: スポットを見せる前に、窓をその画面にする。
// カレントスクリーンがその定義の物なら、そのまま。でなければ、その画面を中に描くスクリーン（定義の viewsInside。カレントスクリーンを先に探す）をカレントにし、中の画面を出す宣言に値を入れる
// （その定義のスクリーンが別に開いていても、中に描くほう。ランドマークは中に描くスクリーンの物を指すことが多いため）。
// 中に描くスクリーンが無ければ、その定義のスクリーン（複数なら最後にカレントにした 1 枚）をカレントスクリーンにする。
// 入れた宣言の前の値は、ツアー（TourRun の restores）に覚え、終えて始める前の場所に戻るときに戻す。どこにも出せなければ何もしない（吹き出しは指す物が無いときと同じ）
import { useCallback } from "react"
import { sameData } from "../../../core/same"
import { NO_STAGE } from "../../../core/stage"
import {
  currentScreen,
  latestScreenOf,
  recentBookScreen,
  screenOfStage,
  stageIn,
  stageListOf,
  type WindowState,
} from "../../../core/window"
import { SCREEN_REFUSED } from "../../../store/actions"
import type { PluginValues } from "../../../store/plugin-state"
import { useReadPluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { useInstance, useReadState, useStoreActions } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { type BookSpot, useShowSpotAt } from "../stand/show-place"
import { viewInsideOf } from "../window/views-inside"
import { type OpenedScreen, sideOf, splitTour, type TourSpot } from "./spot"
import {
  isSceneRun,
  NO_TOUR_SCREEN,
  NOTHING_TO_REOPEN,
  openedIn,
  type StartPlace,
  TOUR_RUN,
  type TourRun,
  type ViewRestore,
} from "./state"
import { type WheelOnCurtain, wheelPageOn } from "./whole-page"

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
        // 前のスポットがブックでない物を開いていたなら、それを閉じてから
        closeTourScreen(actions, run)
        const win = read().window
        const first = actions.openTransientStage()
        if (first === NO_STAGE) return
        stages = [first]
        if (!isSceneRun(run) && splitTour(run.spots)) {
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

// 見せているツアーの、ツアー用データを見せるスクリーン opens を、ツアーのスクリーンとして見せる関数: 前のスポットが同じ物を開いていればそれを
// カレントスクリーンにし、ほかの物なら閉じてから開く
export function useShowTourMadeScreen(): (opens: OpenedScreen) => void {
  const actions = useStoreActions()
  const read = useReadState()
  const readRun = useReadPluginState(kit, TOUR_RUN)
  const update = useUpdatePluginState(kit, TOUR_RUN)
  return useCallback(
    opens => {
      const run = readRun()
      if (!run) return
      const now = read().window.screens.find(s => s.id === run.tourScreen)
      if (now?.transient && now.def === opens.screen && sameData(now.props, opens.props)) {
        actions.makeScreenCurrent(now.id)
        return
      }
      closeTourScreen(actions, run)
      const id = actions.openTransientScreen(opens.screen, opens.props)
      const tourScreen = id === SCREEN_REFUSED ? NO_TOUR_SCREEN : id
      update(was => (was && was.key === run.key ? { ...was, tourScreen } : was))
    },
    [actions, read, readRun, update],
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

// ツアー run を終えたあとのツアーのスクリーンを始末する関数: back なら閉じ、スポットが画面を出すために入れた値を戻して始める前の場所に戻り、そうでなければふつうのスクリーンにして残す
export function useLeaveTourScreen(): (run: TourRun, back: boolean) => void {
  const actions = useStoreActions()
  const goBack = useGoBack()
  const restoreViews = useRestoreTourViews()
  return useCallback(
    (run, back) => {
      if (!back) {
        if (run.tourScreen !== NO_TOUR_SCREEN) actions.keepTransientScreen(run.tourScreen)
        return
      }
      closeTourScreen(actions, run)
      restoreViews(run)
      goBack(run.from)
    },
    [actions, goBack, restoreViews],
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

// 見せているツアーで、画面 view を窓に出す関数
export function useShowTourView(): (view: string) => void {
  const catalog = useCoreCatalog()
  const actions = useStoreActions()
  const instance = useInstance()
  const read = useReadState()
  const readRun = useReadPluginState(kit, TOUR_RUN)
  const update = useUpdatePluginState(kit, TOUR_RUN)
  return useCallback(
    view => {
      const { window: win, pluginValues } = read()
      if (currentScreen(win).def === view) return
      for (const screen of screensCurrentFirst(win)) {
        const inside = viewInsideOf(catalog, screen.def, view)
        if (!inside) continue
        const run = readRun()
        if (run) {
          const same = (r: ViewRestore) => r.screen === screen.id && r.state === inside.state
          const was = run.restores?.find(same)
          const restore: ViewRestore = {
            screen: screen.id,
            state: inside.state,
            value: was ? was.value : valueIn(pluginValues, screen.id, inside.state),
            put: inside.value,
          }
          update(now =>
            now && now.key === run.key
              ? { ...now, restores: [...(now.restores ?? []).filter(r => !same(r)), restore] }
              : now,
          )
        }
        instance.setPluginStateById(inside.state, inside.value, { screen: screen.id })
        actions.makeScreenCurrent(screen.id)
        return
      }
      const opened = latestScreenOf(win, view)
      if (opened !== null) actions.makeScreenCurrent(opened)
    },
    [catalog, actions, instance, read, readRun, update],
  )
}

// ツアー run が画面を出すために入れた宣言を、前の値に戻す関数（前に値が無ければ消して既定に戻す）。
// スクリーンが閉じた・ツアーが最後に入れた値から替わった（利用者が替えた）宣言は戻さない
function useRestoreTourViews(): (run: TourRun) => void {
  const instance = useInstance()
  const read = useReadState()
  return useCallback(
    run => {
      const { window: win, pluginValues } = read()
      for (const r of run.restores ?? []) {
        if (!win.screens.some(s => s.id === r.screen)) continue
        if (sameData(valueIn(pluginValues, r.screen, r.state), r.put))
          instance.setPluginState(r.state, r.screen, r.value)
      }
    },
    [instance, read],
  )
}

const screensCurrentFirst = (win: WindowState) => {
  const current = currentScreen(win)
  return [current, ...win.screens.filter(s => s.id !== current.id)]
}

// スクリーンの範囲の宣言 state の、スクリーン screen の今の値（無ければ undefined）
const valueIn = (values: PluginValues, screen: string, state: string): unknown => values.screens[screen]?.[state]

// ページだけを指すスポットの間に幕の上で回したホイールを、ツアーのスクリーンのステージ stage に見えているページへ送る（whole-page.tsx の wheelPageOn）
export function useWheelTourPage(): (stage: string, e: WheelOnCurtain) => void {
  const actions = useStoreActions()
  return useCallback((stage: string, e: WheelOnCurtain) => wheelPageOn(stage, e, actions.panStageBy), [actions])
}
