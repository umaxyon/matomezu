// プレビューのダイアログからスクラップを掴んで運んでいる間（preview.ts の carrying）の、置く先のステージの見張り（ステージに置くウィジェット。何も描かない）。
// 運んでいる間は、ステージが置こうとしている（点線の枠はページのビューが描く）。離した所で置くのはページのビュー（useScrapCarried を読み、離したときに、押したときと同じ置くコマンドを呼ぶ）。
// 離したあと、置こうとしているのが終わっていれば置けたので、開く前の倍率に戻して終える（書庫は戻さない）。
// 終わっていなければ（紙の外・置けない所）、置こうとするのをやめてダイアログに戻す。ポインタが取り消された・窓から焦点が外れた・Esc も、ダイアログに戻す
import { useEffect } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_PLACING } from "../../../core/stage"
import { stageIn } from "../../../core/window"
import { usePluginState, useResetPluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { useStageId } from "../../../ui/scope"
import { useReadState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { moveHere } from "../zoom"
import { SCRAP_PREVIEW, SCRAP_PREVIEW_DIALOG } from "./preview"

// 描いている場所のステージで、プレビューから掴んだスクラップを運んでいる間か（ページのビューが、離したときに置くのに読む）
export function useScrapCarried(): boolean {
  const state = usePluginState(kit, SCRAP_PREVIEW)
  return state !== NO_STATE && state.carrying
}

export function ScrapCarry() {
  const stage = useStageId()
  const read = useReadState()
  const actions = useActions()
  const state = usePluginState(kit, SCRAP_PREVIEW)
  const update = useUpdatePluginState(kit, SCRAP_PREVIEW)
  const reset = useResetPluginState(kit, SCRAP_PREVIEW)
  const carried = state === NO_STATE ? undefined : state
  const carrying = carried?.carrying === true
  useEffect(() => {
    if (!carrying || !carried) return
    // ダイアログに戻す
    const back = () => {
      actions.stopPlacing()
      update(now => (now === NO_STATE ? now : { ...now, carrying: false }))
      actions.openDialog(SCRAP_PREVIEW_DIALOG.id, { record: carried.record, library: carried.library, places: true })
    }
    // 離したあと（ページのビューが置いたあと）
    const released = () => {
      const now = stageIn(read().window, stage)
      if (now && now.placing === NO_PLACING) {
        moveHere(actions, now, carried.back)
        reset()
      } else back()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopPropagation()
      back()
    }
    window.addEventListener("pointerup", released)
    window.addEventListener("pointercancel", back)
    window.addEventListener("blur", back)
    window.addEventListener("keydown", onKey, { capture: true })
    return () => {
      window.removeEventListener("pointerup", released)
      window.removeEventListener("pointercancel", back)
      window.removeEventListener("blur", back)
      window.removeEventListener("keydown", onKey, { capture: true })
    }
  }, [carrying, carried, actions, read, stage, update, reset])
  return null
}
