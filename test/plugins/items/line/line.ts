// 指定した物どうしを結ぶ線
import type { PlacedLine } from "../../../../web/src/plugins/items/line/placed"

export const line = (id: string, from: string, to: string, props: PlacedLine["props"] = {}): PlacedLine => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props,
})
