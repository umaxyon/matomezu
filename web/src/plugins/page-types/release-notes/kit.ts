// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/release-notes: を付ける）
import { pluginKit } from "../../../plugin-api"
import { RELEASE_NOTES_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/release-notes", RELEASE_NOTES_MESSAGES)
