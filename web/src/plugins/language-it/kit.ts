// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/language-it: を付ける）
import { pluginKit } from "../../plugin-api"
import { LANGUAGE_IT_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/language-it", LANGUAGE_IT_MESSAGES)
