// 描画シェイプのレイヤーに外から物を置く（SlideLayer の SlidePageView が使う）: 落としたファイルと Ctrl+V で貼ったファイルはスクラップにして置き、
// Ctrl+V で貼った写しは、最後にポインタが在った所に貼る
import { type ItemId, NO_PAPER } from "../../../../plugin-api"
import { useCommand } from "../../../../plugin-api/ui"
import { type FileDrop, useClipPasteAt, useFileDrop, useFilePasteAt } from "../../../base/ui"
import { SLIDE_DROP, SLIDE_PASTE_AT, SLIDE_PASTE_CLIPBOARD } from "../commands"
import type { LayerPoints } from "./slide-pointer"

// 落としたファイルを受ける聞き手（ビューのレイヤーに付ける）
export function useSlideDropPaste({ localAt, paperAt }: LayerPoints) {
  // 外から落としたファイルのスクラップを、左上が落とした所に来るよう置く
  const drop = useCommand(SLIDE_DROP.id)
  const placeFile = (d: FileDrop) =>
    drop.run({ page: d.page, item: d.item as ItemId, props: d.props, at: d.at, shift: d.shift })
  const files = useFileDrop(e => paperAt(e) ?? NO_PAPER, placeFile)
  // Ctrl+V で貼ったファイルも、最後にポインタが在った所に置く（紙の外でも、はみ出て映らなくてもその所。ポインタが窓の中を動いていなければ、紙の左上に）
  useFilePasteAt(SLIDE_PASTE_CLIPBOARD.id, p => paperAt(p) ?? NO_PAPER, placeFile)
  // Ctrl+V で貼った写しは、最後にポインタが在った所に貼る（紙の外か、ポインタが窓の中を動いていなければ、写したときの位置に）
  const pasteAt = useCommand(SLIDE_PASTE_AT.id)
  useClipPasteAt(
    SLIDE_PASTE_CLIPBOARD.id,
    p => localAt(p) ?? NO_PAPER,
    (_clip, at) => pasteAt.run(at === NO_PAPER ? {} : { pointer: at }),
  )
  return files
}
