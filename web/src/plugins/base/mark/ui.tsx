// マークの見た目のウィジェット: ブックのレイヤーに置き、開いているブックのマークをスタンドで出す
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { BOOK_LAYERS } from "../stage/slots"
import { MarkLayer } from "./MarkLayer"

export const MARK_LAYER = defineWidget({ id: kit.name("mark-layer"), slots: [BOOK_LAYERS], view: MarkLayer })
