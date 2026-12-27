// 起動エラーの画面を、根に置くウィジェットに結ぶ
import { defineWidget } from "../../../ui/layout"
import { STARTUP_ERROR_ID, StartupErrorView } from "./StartupErrorView"

export const STARTUP_ERROR = defineWidget({ id: STARTUP_ERROR_ID, slots: ["root"], view: StartupErrorView })
