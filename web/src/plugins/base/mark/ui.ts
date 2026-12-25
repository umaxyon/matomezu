// マークの見た目のウィジェット: ブックのレイヤーとスクリーンのレイヤーとダイアログのレイヤーに置き、開いているブックのマークと、描いている所のアンカーが名指すレコード（チケットカードなど）とブック（書庫の本の行など）のマークをスタンドで出す
import { defineWidget } from "../../../ui/layout"
import { DIALOG_LAYERS } from "../dialog-host/slots"
import { kit } from "../kit"
import { BOOK_LAYERS } from "../stage/slots"
import { SCREEN_LAYERS } from "../window/slots"
import { MarkLayer } from "./MarkLayer"

export const MARK_LAYER = defineWidget({
  id: kit.name("mark-layer"),
  slots: [BOOK_LAYERS, SCREEN_LAYERS, DIALOG_LAYERS],
  view: MarkLayer,
})
