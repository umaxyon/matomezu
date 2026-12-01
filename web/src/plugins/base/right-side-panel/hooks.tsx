// 右サイドパネルを開け閉めするフック（持ち方は state.ts）。窓に 1 つだけで、守るのは入れ物（RightSidePanel）。
// 開くのは、ステージに置いてそのステージをカレントにするだけ（ほかのステージで開いていた物は、入れ物が閉じる）

import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { NO_STAGE, NOTHING_OPENED } from "../../../core/stage"
import { screenOf, stageIn } from "../../../core/window"
import { type PluginValues, pluginValueOf } from "../../../store/plugin-state"
import { useResetPluginStateAt, useSetPluginStateAt } from "../../../ui/at-hooks"
import { useStageId } from "../../../ui/scope"
import { useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { kit } from "../kit"
import { SLIDE_MS } from "../window/slide"
import { panelPageOf, RIGHT_SIDE_PANEL_STATE, type RightSidePanelOpen } from "./state"

const panelOf = (s: { pluginValues: PluginValues }, stage: string) =>
  pluginValueOf(s.pluginValues, stage, RIGHT_SIDE_PANEL_STATE)

// 今の押しで右サイドパネルを閉じたか（入れ物が押すたびに決める。閉じたのと同じ押しの click で、押した物がまた開かないように）
export const PressClosedContext = createContext<{ current: boolean }>({ current: false })

// 右サイドパネルを開いているステージ（カレントのステージで開いていればそれ。どこも開いていなければ null）と、開いている物
export function useOpenedRightSidePanel(): { stage: string; open: RightSidePanelOpen } | null {
  const stage = useMatomezuState(s => {
    const ids = screenOf(s.window)
      .stages.map(st => st.id)
      .filter(id => panelOf(s, id))
    return ids.includes(screenOf(s.window).current) ? screenOf(s.window).current : (ids[0] ?? null)
  })
  const open = useMatomezuState(s => (stage ? panelOf(s, stage) : undefined))
  return stage && open ? { stage, open } : null
}

// 右サイドパネルを開いている、どのステージか（入れ物が、窓に 1 つを守るのに使う）
export const useStagesWithRightSidePanel = (): readonly string[] =>
  useMatomezuState(
    useShallow(s =>
      screenOf(s.window)
        .stages.map(st => st.id)
        .filter(id => panelOf(s, id)),
    ),
  )

// 右サイドパネルが開いていないときの値（useRightSidePanel・useRightSidePanelAt）
export const NO_RIGHT_SIDE_PANEL = "none"

// ステージ stage の右サイドパネル（開いていなければ NO_RIGHT_SIDE_PANEL。stage が NO_STAGE なら NO_RIGHT_SIDE_PANEL）
export const useRightSidePanelAt = (stage: string): RightSidePanelOpen | typeof NO_RIGHT_SIDE_PANEL =>
  useMatomezuState(s => (stage === NO_STAGE ? NO_RIGHT_SIDE_PANEL : (panelOf(s, stage) ?? NO_RIGHT_SIDE_PANEL)))

// 右サイドパネルを開く関数（開くとブックスクリーンをカレントスクリーンにする）: ステージ stage で、中身 widget に物 subject を見せる。
// 右サイドパネルを閉じたのと同じ押しなら開かない
export function useOpenRightSidePanelAt(): (
  stage: string,
  open: Pick<RightSidePanelOpen, "widget" | "subject">,
) => void {
  const read = useReadState()
  const set = useSetPluginStateAt(kit, RIGHT_SIDE_PANEL_STATE)
  const { showStage } = useStoreActions()
  const pressClosed = useContext(PressClosedContext)
  return useCallback(
    (stage, open) => {
      if (pressClosed.current) return
      const opened = stageIn(read().window, stage)?.opened
      if (!opened || opened === NOTHING_OPENED) return
      set(stage, { ...open, book: opened.outermost.id, page: panelPageOf(opened) })
      showStage(stage)
    },
    [read, set, showStage, pressClosed],
  )
}

// ステージ stage の右サイドパネルを閉じる関数
export function useCloseRightSidePanelAt(): (stage: string) => void {
  const reset = useResetPluginStateAt(kit, RIGHT_SIDE_PANEL_STATE)
  return useCallback(stage => reset(stage), [reset])
}

// サイドパネル（右か左）を開いたステージが替わってから、幅を動かし終えるまで true（替わったのと同じ描き方で true にし、列の幅と一緒に動きを付ける）。
// 動き終わりの合図は、これが false に戻ること（動きを減らす設定では、すぐ戻る）
export function useSidePanelSliding(stage: string | null): boolean {
  const [settled, setSettled] = useState(stage)
  useEffect(() => {
    if (settled === stage) return
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
    const timer = setTimeout(() => setSettled(stage), reduced ? 0 : SLIDE_MS)
    return () => clearTimeout(timer)
  }, [stage, settled])
  return stage !== settled
}

// ここから下は、描いている場所（ui/scope.tsx）のステージの右サイドパネルを読み書きするフック（プラグインと、骨組みでない部品が使う。ステージを名指さない）。
// 描いている場所がステージでなければ（ステージの外で見るだけに描くページの中など）、開いておらず、開け閉めもしない

// 描いている場所のステージの右サイドパネル（開いていなければ NO_RIGHT_SIDE_PANEL）
export const useRightSidePanel = (): RightSidePanelOpen | typeof NO_RIGHT_SIDE_PANEL =>
  useRightSidePanelAt(useStageId())

// 描いている場所のステージで、右サイドパネルを開く関数（開き方は useOpenRightSidePanelAt と同じ）
export function useOpenRightSidePanel(): (open: Pick<RightSidePanelOpen, "widget" | "subject">) => void {
  const stage = useStageId()
  const openAt = useOpenRightSidePanelAt()
  return useCallback(
    open => {
      if (stage !== NO_STAGE) openAt(stage, open)
    },
    [stage, openAt],
  )
}

// 描いている場所のステージの、右サイドパネルを閉じる関数
export function useCloseRightSidePanel(): () => void {
  const stage = useStageId()
  const close = useCloseRightSidePanelAt()
  return useCallback(() => {
    if (stage !== NO_STAGE) close(stage)
  }, [stage, close])
}
