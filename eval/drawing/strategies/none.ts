// 指針なし（いつも比べる表の 1 行に入れる、今のままの物）
import type { Strategy } from "../../../scripts/eval-drawing/strategy"

const strategy: Strategy = { id: "none", description: "何も差し込まない", inject: () => [] }

export default strategy
