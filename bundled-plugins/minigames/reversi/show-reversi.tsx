// Whether a reversi board is visible in this window, and bringing it to the front
import {
  useContentAreaShown,
  usePluginState,
  useSetPluginStateById,
  useShowControlCenter,
  useUpdatePluginState,
} from "matomezu/ui"
import { useEffect, useId } from "react"
import { kit } from "../kit"
import { BOARDS_SHOWN } from "."

// Whether a reversi board is visible in this window now (the bookmark is shown only when this is false)
export const useBoardShown = () => usePluginState(kit, BOARDS_SHOWN).length > 0

// While the board that calls this is shown in the content area and visible, keep its id among the boards shown
export function useTellShown(): void {
  const shown = useContentAreaShown()
  const id = useId()
  const update = useUpdatePluginState(kit, BOARDS_SHOWN)
  useEffect(() => {
    if (!shown) return
    update(now => [...now.filter(x => x !== id), id])
    return () => update(now => now.filter(x => x !== id))
  }, [shown, id, update])
}

// Bring the control center to the front and make the content area the game pack screen (showing the reversi board) (the browser history gets one entry)
export function useShowReversi(): () => void {
  const setById = useSetPluginStateById()
  const showCenter = useShowControlCenter()
  return () => {
    setById("@matomezu/control-center:content-area", kit.name("minigames-area"), {
      screenDef: "@matomezu/control-center:screen",
    })
    showCenter()
  }
}
