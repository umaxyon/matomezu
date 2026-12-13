// 指針 v1 に、モデル・effort ごとの足し書きを付ける例（モデルで選び分けるストラテジの書き方の見本）
import type { Cell, Injection, Strategy } from "../tool/strategy"
import base from "./guide-v1"

// 小さなモデル・低い effort に足す: 確かめて直す手順を最後にもう一度言う
const small = (cell: Cell) => /haiku|mini|nano/i.test(cell.model) || cell.effort === "low"

const strategy: Strategy = {
  id: "guide-v1-by-model",
  description: "guide-v1 に、小さなモデルと effort low のときだけ、確かめて直す手順を頼みの文の後に念押しする",
  inject: (cell: Cell): Injection[] => [
    ...base.inject(cell),
    ...(small(cell)
      ? [
          {
            point: "prompt-after" as const,
            text: "Before you finish: read_page, and fix every entry of truncated and overlaps. Do not say there are none without reading them.",
            ja: "終える前に read_page を読み、truncated と overlaps を全部直す。読まずに無いと言わない",
          },
        ]
      : []),
  ],
}

export default strategy
