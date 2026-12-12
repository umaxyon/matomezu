// 指針 v1 を図面のタイプの全文に置き、目次で全文を読むよう促す
import { dirname } from "node:path"
import { guide, type Strategy } from "../../../scripts/eval-drawing/strategy"

const root = dirname(import.meta.dir)

const strategy: Strategy = {
  id: "guide-v1",
  description: "指針 v1（guides/v1）を図面のタイプの全文に置き、目次に「描く前に全文を読む」と添える",
  inject: () => [
    { point: "page-type-guide", text: guide(root, "v1") },
    { point: "page-type-index", text: "Has a drawing guide: read this page type's whole entry with actions before drawing." },
  ],
}

export default strategy
