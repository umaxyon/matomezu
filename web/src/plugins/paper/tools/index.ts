// 紙の道具の組（選択・ハンド。回す順）。子を持てる形を置くページのタイプが組を名指す
import { kit } from "../kit"

export const PAPER_TOOLS = kit.defineToolSet({
  id: "paper",
  tools: ["@matomezu/base:select", "@matomezu/base:hand"],
})
