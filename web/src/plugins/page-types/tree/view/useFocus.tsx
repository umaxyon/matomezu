// 節のフォーカスのフック: 背景編集モードに入ると外し、ページ全体を収める。節を選ぶ・節の書き換えを始める・ページが替わると、付いた状態に戻る

import { useEffect, useRef } from "react"
import type { StageView } from "../../../../plugin-api"
import { NOT_EDITING } from "../../../../plugin-api"
import { useCommand, usePluginState, useResetPluginState, useSetPluginState } from "../../../../plugin-api/ui"
import { kit } from "../kit"
import { TREE_FOCUS_RELEASED_STATE } from "../states"

// 節のフォーカスが付いているか。背景編集モードに入ると外し、ページ全体を収める（出ても外れたまま、見え方も変えない）。
// 選びが空でなくなる（節を選ぶ）・節の書き換えを始める・ページが替わると、付いた状態に戻る
export function useFocus(stage: StageView, page: string | undefined): boolean {
  const released = usePluginState(kit, TREE_FOCUS_RELEASED_STATE)
  const writeFocus = useSetPluginState(kit, TREE_FOCUS_RELEASED_STATE)
  const resetFocus = useResetPluginState(kit, TREE_FOCUS_RELEASED_STATE)
  const fit = useCommand("@matomezu/base:zoom-fit")
  const background = stage.edits === "slide"
  const items = stage.edits === "items"
  const selecting = stage.selection.length > 0
  const editing = stage.editing !== NOT_EDITING
  const fitRef = useRef(fit)
  fitRef.current = fit
  const was = useRef(page)
  // biome-ignore lint/correctness/useExhaustiveDependencies: ページが替わったときだけ戻す
  useEffect(() => {
    if (was.current === page) return
    was.current = page
    resetFocus()
  }, [page])
  // ページを替えて入るとき（ページの右クリックのメニュー）は、替えたあとに外すので、この順
  // biome-ignore lint/correctness/useExhaustiveDependencies: 入ったときだけ外す
  useEffect(() => {
    if (!background) return
    writeFocus(true)
    fitRef.current.run()
  }, [background])
  useEffect(() => {
    if (items && released && (selecting || editing)) resetFocus()
  }, [items, released, selecting, editing, resetFocus])
  return !released && !background
}
