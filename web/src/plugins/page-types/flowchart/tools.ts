// フローチャートの道具: base の選択・ハンド・鳥の組（図面と同じ組）
import { kit } from "./kit"

export const FLOWCHART_TOOLS = kit.defineToolSet({
  id: "flowchart",
  tools: ["@matomezu/base:select", "@matomezu/base:hand", "@matomezu/base:bird"],
})
