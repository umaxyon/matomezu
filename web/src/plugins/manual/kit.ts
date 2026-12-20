// マニュアルの定義に名前を付ける
import { pluginKit } from "../../plugin-api"
import { MANUAL_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/manual", MANUAL_MESSAGES)
