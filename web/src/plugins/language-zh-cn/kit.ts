// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/language-zh-cn: を付ける）
import { pluginKit } from "../../plugin-api"
import { LANGUAGE_ZH_CN_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/language-zh-cn", LANGUAGE_ZH_CN_MESSAGES)
