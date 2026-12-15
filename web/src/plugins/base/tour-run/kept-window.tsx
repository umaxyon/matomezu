// ツアーの場面を持つツアーの間に利用者が押して変わる、窓の物: 始める前の様子を覚え、終えたら戻す（窓の中だけの書き込みを捨てたあとに呼ぶ）。
// 戻すのは、開いていたスクリーン（ツアーの間に開いたスクリーンは閉じ、枚数を超えて閉じた物は開き直す）・道具・郵便箱のタブと選んだ郵便・
// 伝言の送り先。書いている途中の伝言のスタンドは閉じる。コントロールセンターの中身などスポットと同じ物は tour-screen.tsx が戻す
import { useCallback } from "react"
import { NO_STAGE } from "../../../core/stage"
import { currentScreen, currentStageOf, stageIn } from "../../../core/window"
import { type PluginPlace, WINDOW_PLACE } from "../../../store/plugin-state"
import { toolAt } from "../../../store/tools-at"
import { useActor, useControlCenter, useInstance, useReadState, useStoreActions } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { MAILBOX_PICKED, MAILBOX_TAB } from "../mail/states"
import { BIRD_TOOL, NOTE_LAST_RECIPIENT, NOTE_STAND } from "../note"
import { SELECT_TOOL } from "../tool-switch/tools"
import { type KeptWindow, NOTHING_TO_REOPEN, openedIn } from "./state"

const SCREEN_STATES = [MAILBOX_TAB.id, MAILBOX_PICKED.id]

// 始める前の窓を覚える関数
export function useKeepWindow(): () => KeptWindow {
  const read = useReadState()
  const catalog = useCoreCatalog()
  const controlCenter = useControlCenter()
  const actor = useActor()
  return useCallback(() => {
    const state = read()
    const { window: win, pluginValues } = state
    const tools = win.screens.flatMap(s => {
      const stage = currentStageOf(s)
      const at = stage === NO_STAGE ? s.id : stage
      const tool = toolAt(catalog, controlCenter, state, at, actor)
      return tool === null ? [] : [{ at, tool }]
    })
    const states = win.screens.flatMap(s =>
      SCREEN_STATES.map(id => ({ id, at: s.id as PluginPlace, value: pluginValues.screens[s.id]?.[id] })),
    )
    return {
      screens: win.screens.map(s => ({ id: s.id, to: openedIn(win, currentStageOf(s)) })),
      tools,
      states: [
        ...states,
        { id: NOTE_LAST_RECIPIENT.id, at: WINDOW_PLACE, value: pluginValues.window[NOTE_LAST_RECIPIENT.id] },
        ...win.screens.map(s => ({ id: NOTE_STAND.id, at: s.id as PluginPlace, value: undefined })),
      ],
    }
  }, [read, catalog, controlCenter, actor])
}

// 覚えた窓 kept に戻す関数（カレントスクリーンは、始める前の場所に戻す関数が決める）。
// ツアーの間に無くなったスクリーン・ステージの物は戻さない
export function useRestoreWindow(): (kept: KeptWindow) => void {
  const read = useReadState()
  const actions = useStoreActions()
  const instance = useInstance()
  return useCallback(
    kept => {
      const had = new Set(kept.screens.map(s => s.id))
      for (const s of read().window.screens) if (!had.has(s.id) && !s.transient) actions.closeScreen(s.id)
      for (const s of kept.screens) {
        const gone = !read().window.screens.some(now => now.id === s.id)
        if (gone && s.to !== NOTHING_TO_REOPEN) actions.openToStage(s.to, NO_STAGE)
      }
      const win = read().window
      const isOpen = (id: string) => win.screens.some(s => s.id === id)
      for (const t of kept.tools) if (isOpen(t.at) || stageIn(win, t.at)) actions.setTool(t.at, t.tool)
      instance.setPluginStates(
        kept.states.flatMap(s =>
          s.at === WINDOW_PLACE || isOpen(s.at as string) ? [[s.id, s.at, s.value] as const] : [],
        ),
      )
    },
    [read, actions, instance],
  )
}

// 今のカレントスクリーンの道具が鳥ツールなら、選択ツールにする関数（鳥ツールのままだと、ボタンや行を押しても伝言のスタンドが開く）
export function useLeaveBirdTool(): () => void {
  const read = useReadState()
  const actions = useStoreActions()
  const catalog = useCoreCatalog()
  const controlCenter = useControlCenter()
  const actor = useActor()
  return useCallback(() => {
    const state = read()
    const screen = currentScreen(state.window)
    const stage = currentStageOf(screen)
    const at = stage === NO_STAGE ? screen.id : stage
    if (toolAt(catalog, controlCenter, state, at, actor) === BIRD_TOOL.id) actions.setTool(at, SELECT_TOOL.id)
  }, [read, actions, catalog, controlCenter, actor])
}
