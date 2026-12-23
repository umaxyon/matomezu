// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/model-trial: を付ける）
import { pluginKit } from "../../plugin-api"
import { MODEL_TRIAL_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/model-trial", MODEL_TRIAL_MESSAGES)
