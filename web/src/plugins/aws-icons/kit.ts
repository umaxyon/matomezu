// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/aws-icons: を付ける）
import { pluginKit } from "../../plugin-api"
import { AWS_ICONS_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/aws-icons", AWS_ICONS_MESSAGES)
