// プレビューのダイアログからスクラップを掴んで運んでいる間の、置く先のステージの見張り（ステージに置くウィジェット。何も描かない）。
// 運んでいる間は、プレビューの状態（preview.ts）があり、ステージの「離したときに置く」印（toolbox/release.ts）が立っている。点線の枠はページのビューが描き、離した所で置くのもページのビュー。
// 離したあと、置こうとしているのが終わっていれば置けたので、開く前の倍率に戻して終える（書庫は戻さない）。
// 終わっていなければ（紙の外・置けない所）、置こうとするのをやめてダイアログに戻す。ポインタが取り消された・窓から焦点が外れた・Esc も、ダイアログに戻す。
// 見張りは 2 つを前提にする: window の pointerup は、ページのビューの onPointerUp（React は根で受ける）のあとに来る。置くコマンドは、置けたら置こうとするのをやめる
import { useEffect } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_PLACING } from "../../../core/stage"
import { stageIn } from "../../../core/window"
import { usePluginState, useResetPluginState } from "../../../ui/plugin-state-hooks"
import { useStageId } from "../../../ui/scope"
import { useReadState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { PLACES_ON_RELEASE } from "../toolbox/release"
import { usePlacesOnRelease } from "../toolbox/use-places-on-release"
import { moveHere } from "../zoom"
import { SCRAP_PREVIEW, SCRAP_PREVIEW_DIALOG } from "./preview"

export function ScrapCarry() {
  const stage = useStageId()
  const read = useReadState()
  const actions = useActions()
  const state = usePluginState(kit, SCRAP_PREVIEW)
  const onRelease = usePlacesOnRelease()
  const resetPreview = useResetPluginState(kit, SCRAP_PREVIEW)
  const resetRelease = useResetPluginState(kit, PLACES_ON_RELEASE)
  const shown = state === NO_STATE ? undefined : state
  useEffect(() => {
    if (!onRelease || !shown) return
    // ダイアログに戻す
    const back = () => {
      actions.stopPlacing()
      resetRelease()
      actions.openDialog(SCRAP_PREVIEW_DIALOG.id, { record: shown.record, library: shown.library, places: true })
    }
    // 離したあと（ページのビューが置いたあと）
    const released = () => {
      const now = stageIn(read().window, stage)
      if (now && now.placing === NO_PLACING) {
        moveHere(actions, now, shown.back)
        resetRelease()
        resetPreview()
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
  }, [onRelease, shown, actions, read, stage, resetPreview, resetRelease])
  return null
}
