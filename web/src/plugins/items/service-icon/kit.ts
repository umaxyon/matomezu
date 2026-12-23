// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/service-icon: を付ける）
import { pluginKit } from "../../../plugin-api"
import { SERVICE_ICON_SHAPE_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/service-icon", SERVICE_ICON_SHAPE_MESSAGES)
