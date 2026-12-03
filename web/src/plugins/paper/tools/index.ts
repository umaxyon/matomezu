// 紙の道具の組（選択・ハンド・鳥。回す順）。図面とフローチャートのタイプが組を名指す
import { kit } from "../kit"

export const PAPER_TOOLS = kit.defineToolSet({
  id: "paper",
  tools: ["@matomezu/base:select", "@matomezu/base:hand", "@matomezu/base:bird"],
  places: "@matomezu/base:select",
})
