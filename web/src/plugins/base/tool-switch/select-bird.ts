// 選択と鳥ツールの組: 紙をずらさず、ふつうにスクロールするステージ（マークダウンのページなど）の道具。選択はそのステージのいつもの動き、
// 鳥は押した物を AI に伝える（鳥は joins でどの組にも入るので、ここには並べない）

import { kit } from "../kit"
import { SELECT_TOOL } from "./tools"

export const SELECT_BIRD_TOOLS = kit.defineToolSet({ id: "select-bird", tools: [SELECT_TOOL.id] })
