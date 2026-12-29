// Change what the content area of the control center shows
import type { PluginStateId, ScreenId } from "matomezu/catalog"
import { useSetPluginStateById, useShowControlCenter } from "matomezu/ui"

const CONTENT_AREA = "@matomezu/control-center:content-area" satisfies PluginStateId
const CONTROL_CENTER_SCREEN = "@matomezu/control-center:screen" satisfies ScreenId

// Bring the control center to the front and set the content area to area (the browser history gets one entry)
export function useShowArea(): (area: string) => void {
  const setById = useSetPluginStateById()
  const showCenter = useShowControlCenter()
  return area => {
    setById(CONTENT_AREA, area, { screenDef: CONTROL_CENTER_SCREEN })
    showCenter()
  }
}
