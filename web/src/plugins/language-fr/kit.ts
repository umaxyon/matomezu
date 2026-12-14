// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/language-fr: を付ける）
import { pluginKit } from "../../plugin-api"
import { LANGUAGE_FR_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/language-fr", LANGUAGE_FR_MESSAGES)
