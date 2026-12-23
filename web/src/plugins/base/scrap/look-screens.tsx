// スクラップルックが、描いている所でないスクリーン・ステージを扱う操作（骨組み）: 書庫を戻す・元のページを上の行で開く（開くのは look-open.ts のコマンド）
import { NO_STATE } from "../../../core/def/plugin-state"
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { useScreenIdHere } from "../../../ui/screen-context"
import { useReadState, useStoreActions } from "../../../ui/store-context"
import { kit } from "../kit"
import { openInUpperRow } from "../window/lower-row"
import { SPLIT_ROWS, withWide } from "../window/split"
import { SCRAP_LOOK } from "./look"

// 描いている所のステージのスクラップルックを開いた書庫について、引っ込めたのをやめ（上の行を広げたのを戻し）、その書庫のスクリーンを今にする関数（スクラップルックの状態が無ければ何もしない）
export function useBackToLibrary(): () => void {
  const read = useReadState()
  const store = useStoreActions()
  const state = usePluginState(kit, SCRAP_LOOK)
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
    const stage = openInUpperRow(store, () => read().window, here, { to: "book", book: outermost })
    store.openPageById(stage, page)
  }
}
