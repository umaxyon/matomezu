// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/language-de: を付ける）
import { pluginKit } from "../../plugin-api"
import { LANGUAGE_DE_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/language-de", LANGUAGE_DE_MESSAGES)
