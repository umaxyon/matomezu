// マークの見た目のウィジェット: ブックのレイヤーとスクリーンのレイヤーに置き、開いているブックのマークと、描いている所のアンカーが名指すブックのマーク（書庫の本の行など）をスタンドで出す
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { BOOK_LAYERS } from "../stage/slots"
import { SCREEN_LAYERS } from "../window/slots"
import { MarkLayer } from "./MarkLayer"

export const MARK_LAYER = defineWidget({
  id: kit.name("mark-layer"),
  slots: [BOOK_LAYERS, SCREEN_LAYERS],
  view: MarkLayer,
})
