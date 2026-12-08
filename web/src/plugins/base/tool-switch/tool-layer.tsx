// 道具のレイヤー（鳥の道具・用語の道具など、開いた所の中で押したのを道具が受けるウィジェット）の土台:
// 開いた所の今の道具がその道具の間だけ描く WhileTool、道具を問う所 useToolPlace、
// 押すのを受けるビュー（ステージのビューか、道具を使うスクリーン）と、その中の知らせた iframe の文書で、押したのを中の物より先に（capture で）受ける onToolView
import type { ReactNode } from "react"
import type { ToolPlace } from "../../../core/def/tool"
import { openedAt } from "../../../store/dialogs"
import { toolAt } from "../../../store/tools-at"
import { useActor, useCatalog, useControlCenter, useMatomezuState } from "../../../ui/store-context"
import { NO_TOOL_PLACE, useToolPlaceAt } from "../../../ui/tool-place"

export { NO_TOOL_PLACE }

import { useAnchorsPlace } from "../stand/anchors"
import { onStageIframes } from "../utils/iframes"

// 道具が押すのを受ける所（ステージのビューか、スクリーン）。レイヤーの中の要素から closest で探す
export const TOOL_VIEW = "[data-stage], [data-screen]"

// 道具が受けない所（スタンドのレイヤーの中。スタンド・吹き出しはいつもどおり押せる）
export const STAND_LAYER = "[data-stand-layer]"

// 開いた所の今の道具が tool の間だけ children を描く
export function WhileTool({ tool, children }: { tool: string; children: ReactNode }) {
  const place = useAnchorsPlace()
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const now = useMatomezuState(s => (place ? toolAt(catalog, controlCenter, s, openedAt(place), actor) : null))
  return now === tool ? children : null
}

// 開いた所で道具を問う所（道具の定義の usable が受ける物と同じ。道具を使わない所は NO_TOOL_PLACE）
export function useToolPlace(): ToolPlace | typeof NO_TOOL_PLACE {
  const place = useAnchorsPlace()
  return useToolPlaceAt(place ? openedAt(place) : null)
}

// ビュー view に CSS のクラス held（道具のカーソルなど）を付け、view と、その中の知らせた iframe の文書（あとから知らせた物にも）で listen を行う。
// iframe の文書にはステージの CSS が届かないので、view のカーソルを写す。返した関数で外す
export function onToolView(view: Element, held: string, listen: (at: EventTarget) => () => void): () => void {
  const unlisten = listen(view)
  view.classList.add(held)
  const cursor = getComputedStyle(view).cursor
  const unlistenFrames = onStageIframes(view, doc => {
    const style = doc.createElement("style")
    style.textContent = `html, html * { cursor: ${cursor} !important }`
    doc.head.append(style)
    const stop = listen(doc)
    return () => {
      stop()
      style.remove()
    }
  })
  return () => {
    unlisten()
    unlistenFrames()
    view.classList.remove(held)
  }
}
