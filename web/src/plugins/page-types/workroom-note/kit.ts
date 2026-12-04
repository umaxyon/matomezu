// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/workroom-note: を付ける）
import { pluginKit } from "../../../plugin-api"
import { WORKROOM_NOTE_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/workroom-note", WORKROOM_NOTE_MESSAGES)
