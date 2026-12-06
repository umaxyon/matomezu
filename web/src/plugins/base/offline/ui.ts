// 常駐とつながらないときの札のウィジェット（根に置く）
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { OfflineMark } from "./OfflineMark"

export const OFFLINE_MARK = defineWidget({ id: kit.name("offline-mark"), slots: ["root"], view: OfflineMark })
