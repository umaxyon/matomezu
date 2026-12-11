// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/class-er: を付ける）
import { pluginKit } from "../../../plugin-api"
import { CLASS_ER_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/class-er", CLASS_ER_MESSAGES)
