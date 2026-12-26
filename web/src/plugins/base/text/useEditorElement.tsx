// 入力Form（RichInput）の要素を指す ref。装飾のボックスを立てる所に渡す。書いていない間は null
import { type RefObject, useMemo } from "react"
import type { RichInputHandle } from "./RichInput"

export const useEditorElement = (editor: RefObject<RichInputHandle | null>): RefObject<HTMLElement | null> =>
  useMemo(
    () => ({
      get current() {
        return editor.current?.element ?? null
      },
    }),
    [editor],
  )
