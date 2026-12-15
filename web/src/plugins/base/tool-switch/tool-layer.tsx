// 道具のレイヤー（鳥ツール・用語の道具など、開いた所の中で押したのを道具が受けるウィジェット）の土台:
// 開いた所の今の道具がその道具の間だけ描く WhileTool、道具を問う所 useToolPlace、今の道具を呼んだときの値で読む useReadTool、
// 押すのを受けるビュー（ステージのビューか、道具を使うスクリーン）と、その中の知らせた iframe の文書で、押したのを中の物より先に（capture で）受ける onToolView
import type { ReactNode } from "react"
import type { ToolPlace } from "../../../core/def/tool"
import { openedAt } from "../../../store/dialogs"
import { toolAt } from "../../../store/tools-at"
import { useActor, useCatalog, useControlCenter, useMatomezuState, useReadState } from "../../../ui/store-context"
import { NO_TOOL_PLACE, useToolPlaceAt } from "../../../ui/tool-place"
import { useAnchorsPlace } from "../stand/anchor-context"
import { onStageIframes } from "../utils/iframes"

export { NO_TOOL_PLACE }

// 道具が押すのを受ける所（ステージのビューか、スクリーン）。レイヤーの中の要素から closest で探す
export const TOOL_VIEW = "[data-dialog-body], [data-stage], [data-screen]"

// ビューの操作の所（ペインの切り替えのツールバーなど）
const CONTROL = "button, a[href], [role=toolbar]"

// 要素 el が、道具の間もいつもどおり押せる操作（ボタン・リンク・ツールバー）の中か
export const pressesControl = (el: Element): boolean => el.closest(CONTROL) !== null

// 開いた所の今の道具が tool の間だけ children を描く
export function WhileTool({ tool, children }: { tool: string; children: ReactNode }) {
  const place = useAnchorsPlace()
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const now = useMatomezuState(s => (place ? toolAt(catalog, controlCenter, s, openedAt(place), actor) : null))
  return now === tool ? children : null
}

// 開いた所の今の道具を、呼んだときの値で読む関数を返す（道具の無い所では null）
export function useReadTool(): () => string | null {
  const place = useAnchorsPlace()
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const read = useReadState()
  return () => (place ? toolAt(catalog, controlCenter, read(), openedAt(place), actor) : null)
}

// 開いた所で道具を問う所（道具の定義の usable が受ける物と同じ。道具を使わない所は NO_TOOL_PLACE）
export function useToolPlace(): ToolPlace | typeof NO_TOOL_PLACE {
  const place = useAnchorsPlace()
  return useToolPlaceAt(place ? openedAt(place) : null)
}

// 要素 inside を含むビュー（ステージのビューか、道具を使うスクリーン）に CSS のクラス held（道具のカーソルなど）を付け、
// ビューと、その中の知らせた iframe の文書（あとから知らせた物にも）で listen を行う（初めはビュー）。
// iframe の文書にはステージの CSS が届かないので、ビューのカーソルを写す。返した関数で外す。ビューの外なら何もしない
export function onToolView(inside: Element, held: string, listen: (at: Element | Document) => () => void): () => void {
  const view = inside.closest(TOOL_VIEW)
  if (!view) return () => {}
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
