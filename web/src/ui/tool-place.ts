// 道具を問う所（core/def/tool.ts の ToolPlace）を、開いた所ごとに画面で読むフック。道具のレイヤー（base の tool-switch/tool-layer.tsx）が使う
import { useRef } from "react"
import type { ToolPlace } from "../core/def/tool"
import { toolPlaceAt } from "../store/tools-at"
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
