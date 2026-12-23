// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/sequence: を付ける）
import { pluginKit } from "../../../plugin-api"
import { SEQUENCE_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/sequence", SEQUENCE_MESSAGES)
