// 指針 v1 を図面のタイプの全文に置き、目次で全文を読むよう促す
import { dirname } from "node:path"
import { guide, guideJa, type Strategy } from "../tool/strategy"

const root = dirname(import.meta.dir)

const strategy: Strategy = {
  id: "guide-v1",
  description: "指針 v1（guides/v1）を図面のタイプの全文に置き、目次に「描く前に全文を読む」と添える",
  inject: () => [
    { point: "page-type-guide", text: guide(root, "v1"), ja: guideJa(root, "v1") },
    {
      point: "page-type-index",
      text: "Has a drawing guide: read this page type's whole entry with actions before drawing.",
      ja: "描き方の指針がある: 描く前に、actions でこのページのタイプの全文を読む",
    },
  ],
}

export default strategy
