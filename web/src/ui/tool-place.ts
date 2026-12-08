// 道具を問う所（core/def/tool.ts の ToolPlace）と、道具を並べて見せる所に出す道具を、開いた所ごとに画面で読むフック。
// 道具のレイヤー（base の tool-switch/tool-layer.tsx）と、道具の切り替え・右プレスメニューが使う
import { useMemo, useRef } from "react"
import type { ToolId } from "../core/catalog"
import type { ToolPlace } from "../core/def/tool"
import { shownToolsAt, toolPlaceAt } from "../store/tools-at"
import { useCatalog, useMatomezuState } from "./store-context"

// useToolPlaceAt の、道具を使わない所での答え
export const NO_TOOL_PLACE = "none"

type Answer = ToolPlace | typeof NO_TOOL_PLACE

// 開いた所 at（無ければ null）で道具を問う所（道具の定義の usable が受ける物と同じ値）
export function useToolPlaceAt(at: string | null): Answer {
  const catalog = useCatalog().core
  // 状態が変わるたびに組み直すので、中身が同じなら前の値を返す（比べるのに文字にするだけで、返すのは組んだ値）
  const last = useRef<{ key: string; place: Answer }>({ key: JSON.stringify(NO_TOOL_PLACE), place: NO_TOOL_PLACE })
  return useMatomezuState(s => {
    const place = (at !== null && toolPlaceAt(catalog, s, at)) || NO_TOOL_PLACE
    const key = JSON.stringify(place)
    if (key !== last.current.key) last.current = { key, place }
    return last.current.place
  })
}

// 道具を並べて見せる所に出す道具（回す順）と、そのうち組が自分で並べた道具の数（残りは joins で入った道具）
export interface ShownTools {
  tools: readonly ToolId[]
  own: number
}

const NO_SHOWN_TOOLS: ShownTools = { tools: [], own: 0 }

// 開いた所 at（無ければ null）で、道具を並べて見せる所に出す道具（道具を使わない所は、何も無い。store/tools-at.ts の shownToolsAt）
export function useShownToolsAt(at: string | null): ShownTools {
  const catalog = useCatalog().core
  // 並びを文字で比べて、変わったときだけ組み直す
  const key = useMatomezuState(s => {
    const shown = at === null ? null : shownToolsAt(catalog, s, at)
    return shown ? [shown.own, ...shown.tools].join("\n") : ""
  })
  return useMemo(() => {
    if (key === "") return NO_SHOWN_TOOLS
    const [own, ...tools] = key.split("\n")
    return { tools: tools as ToolId[], own: Number(own) }
  }, [key])
}
