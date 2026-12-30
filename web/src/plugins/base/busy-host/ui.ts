// 処理中の表示のウィジェット: 根に置き、行った事の結果を待つ間に窓を薄く覆って輪を出す
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { BusyHost } from "./BusyHost"

export const BUSY_HOST = defineWidget({ id: kit.name("busy-host"), slots: ["root"], view: BusyHost })
