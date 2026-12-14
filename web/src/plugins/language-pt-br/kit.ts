// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/language-pt-br: を付ける）
import { pluginKit } from "../../plugin-api"
import { LANGUAGE_PT_BR_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/language-pt-br", LANGUAGE_PT_BR_MESSAGES)
