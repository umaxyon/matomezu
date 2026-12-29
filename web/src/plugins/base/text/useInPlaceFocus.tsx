// 自分の字をその場で書く項目のビューの、焦点と書き終わり。項目の要素に root を、入力Form に editor を付ける
import { useEffect, useRef } from "react"
import { onPressAnywhere } from "../utils/iframes"
import { inTextAssist } from "../utils/text-assist-area"
import type { RichInputHandle } from "./RichInput"

// only は、この項目だけが選ばれているか。writing は、字を書いているか。settle は、書いている字を確定して書き終える（useInPlaceInput の settle）
export function useInPlaceFocus({ only, writing, settle }: { only: boolean; writing: boolean; settle(): void }) {
  // 1 つだけ選ばれたとき、どこにも焦点が無ければ自分に焦点を入れる（Enter で字を書き始められるように）。書き終えたときも戻す
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!only || writing) return
    const now = document.activeElement
    if (!now || now === document.body) root.current?.focus({ preventScroll: true })
  }, [only, writing])
  // 入力Formと入力Form の補助の外を押したら、選びが替わるより先に書き終える
  const editor = useRef<RichInputHandle>(null)
  const settleNow = useRef(settle)
  settleNow.current = settle
  useEffect(() => {
    if (!writing) return
    return onPressAnywhere((e: PointerEvent) => {
      const at = e.target instanceof Element ? e.target : null
      if (at && (editor.current?.element?.contains(at) || inTextAssist(at))) return
      settleNow.current()
    })
  }, [writing])
  return { root, editor }
}
