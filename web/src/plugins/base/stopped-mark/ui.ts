// 止めた所の印を、土台のスロット stopped に置くウィジェットに結ぶ
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { StoppedMarkView } from "./StoppedMarkView"

export const STOPPED_MARK = defineWidget({ id: kit.name("stopped-mark"), slots: ["stopped"], view: StoppedMarkView })
