// シーケンス図の道具: 編集と、base のハンド（紙をずらして全体を見る）の組
import { kit } from "./kit"

export const EDIT_TOOL = kit.defineTool({
  id: "edit",
  title: "Edit tool",
  performs: [
    kit.name("step-add"),
    kit.name("step-update"),
    kit.name("step-remove"),
    kit.name("step-move"),
    kit.name("steps-wrap"),
    kit.name("step-unwrap"),
    kit.name("section-add"),
    kit.name("lifeline-add"),
    kit.name("lifeline-update"),
    kit.name("lifeline-remove"),
    kit.name("lifeline-move"),
  ],
})

export const SEQUENCE_TOOLS = kit.defineToolSet({
  id: "sequence",
  tools: [EDIT_TOOL.id, "@matomezu/base:hand"],
})
