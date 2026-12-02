// スクラップのプレビューが、描いている所でないスクリーン・ステージを扱う操作（骨組み）: 書庫から置く先のステージにプレビューを開く・書庫を戻す・元のページを上の行で開く
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_STAGE } from "../../../core/stage"
import { screenOfStage, stageIn } from "../../../core/window"
import { useSetPluginStateAt, useStageAt } from "../../../ui/at-hooks"
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { useScreenIdHere } from "../../../ui/screen-context"
import { useCatalog, useInstance, useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { kit } from "../kit"
import { placesHere } from "../toolbox/toolbox"
import { showBookInUpperRow, stageAboveLower } from "../window/lower-row"
import { SPLIT_ROWS, withWide } from "../window/split"
import { scrapFrameOfStage } from "./frame"
import { SCRAP_PREVIEW, SCRAP_PREVIEW_DIALOG } from "./preview"

// スクラップのレコードのプレビューを開く関数: 書庫のスクリーンと上下に並んだブックスクリーンのカレントのステージに置けるなら、そのステージの見え方を覚え、
// 書庫を引っ込めて（上の行を窓いっぱいに広げる）そのステージに置く形で開く。置けなければ、書庫のスクリーンに見るだけで開く
export function useOpenPreview(): (record: string) => void {
  const catalog = useCatalog().core
  const here = useScreenIdHere()
  const read = useReadState()
  const store = useStoreActions()
  const places = placesHere(useInstance())
  const stage = useMatomezuState(s =>
    here === undefined
      ? NO_STAGE
      : stageAboveLower(
          s.window.screens.map(sc => ({ id: sc.id, currentStage: sc.stages?.current ?? NO_STAGE })),
          s.window.arrangementValue,
          here,
        ),
  )
  const frame = scrapFrameOfStage(catalog, useStageAt(stage))
  const setAt = useSetPluginStateAt(kit, SCRAP_PREVIEW)
  return record => {
    if (here === undefined) return
    const win = read().window
    const now = stageIn(win, stage)
    const upper = screenOfStage(win, stage)?.id
    if (frame === null || !places || !now || upper === undefined) {
      store.openDialog(here, SCRAP_PREVIEW_DIALOG.id, { record, places: false })
      return
    }
    setAt(stage, { record, library: here, back: { zoom: now.zoom, pan: now.pan } })
    store.setScreenArrangement(SPLIT_ROWS.id, withWide(win.arrangementValue, upper))
    store.makeScreenCurrent(upper)
    store.openDialog(stage, SCRAP_PREVIEW_DIALOG.id, { record, places: true })
  }
}

// 描いている所のステージのプレビューを開いた書庫について、引っ込めたのをやめ（上の行を広げたのを戻し）、その書庫のスクリーンを今にする関数（プレビューの状態が無ければ何もしない）
export function useBackToLibrary(): () => void {
  const read = useReadState()
  const store = useStoreActions()
  const state = usePluginState(kit, SCRAP_PREVIEW)
  return () => {
    if (state === NO_STATE) return
    store.setScreenArrangement(SPLIT_ROWS.id, withWide(read().window.arrangementValue, undefined))
    store.makeScreenCurrent(state.library)
  }
}

// 描いている所の書庫のスクリーンと上下に並んだ行に、いちばん外のブック・バインダ outermost を出し、ページ page を開く関数（スクリーンの中でなければ何もしない）
export function useOpenPageInUpperRow(): (outermost: string, page: string) => void {
  const read = useReadState()
  const store = useStoreActions()
  const here = useScreenIdHere()
  return (outermost, page) => {
    if (here === undefined) return
    const stage = showBookInUpperRow(store, () => read().window, here, outermost)
    store.openPageById(stage, page)
  }
}
