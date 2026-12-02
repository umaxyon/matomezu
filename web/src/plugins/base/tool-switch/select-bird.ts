// 選択と鳥の道具の組: 紙をずらさず、ふつうにスクロールするステージ（マークダウンのページなど）の道具。選択はそのステージのいつもの動き、鳥は押した物を AI に伝える

import { kit } from "../kit"
import { BIRD_TOOL } from "../note"
import { SELECT_TOOL } from "./tools"

export const SELECT_BIRD_TOOLS = kit.defineToolSet({ id: "select-bird", tools: [SELECT_TOOL.id, BIRD_TOOL.id] })
