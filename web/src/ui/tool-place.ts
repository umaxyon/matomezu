// 道具を問う所（core/def/tool.ts の ToolPlace）を、開いた所ごとに画面で読むフック。道具のレイヤー（base の tool-switch/tool-layer.tsx）が使う
import { useMemo } from "react"
import type { ToolPlace } from "../core/def/tool"
import { toolPlaceAt } from "../store/tools-at"
import { useCatalog, useMatomezuState } from "./store-context"

// useToolPlaceAt の、道具を使わない所での答え
export const NO_TOOL_PLACE = "none"

// 開いた所 at（無ければ null）で道具を問う所（道具の定義の usable が受ける物と同じ）
export function useToolPlaceAt(at: string | null): ToolPlace | typeof NO_TOOL_PLACE {
  const catalog = useCatalog().core
  // 選ぶたびに組み直すので、同じ所なら同じ値を返すよう、文字にして比べる
  const key = useMatomezuState(s => JSON.stringify((at !== null && toolPlaceAt(catalog, s, at)) || NO_TOOL_PLACE))
  return useMemo(() => JSON.parse(key) as ToolPlace | typeof NO_TOOL_PLACE, [key])
}
