// 指針 v1 を頼みの文の前に置く（置き場所だけを guide-v1 と比べる）
import { dirname } from "node:path"
import { guide, type Strategy } from "../../../scripts/eval-drawing/strategy"

const root = dirname(import.meta.dir)

const strategy: Strategy = {
  id: "guide-v1-prompt",
  description: "指針 v1 を、ページのタイプでなく頼みの文の前に置く",
  inject: () => [{ point: "prompt-before", text: `Drawing guide:\n${guide(root, "v1")}` }],
}

export default strategy
