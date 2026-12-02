// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/emoji: を付ける）
import { pluginKit } from "../../plugin-api"
import { EMOJI_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/emoji", EMOJI_MESSAGES)
