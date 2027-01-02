// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/bird: を付ける）
import { pluginKit } from "../../../plugin-api"
import { BIRD_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/bird", BIRD_MESSAGES)
