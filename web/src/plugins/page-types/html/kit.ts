// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/html: を付ける）
import { pluginKit } from "../../../plugin-api"
import { HTML_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/html", HTML_MESSAGES)
