// チケットカードを初めて測るまでの高さ（px）。幅 226px から枠と左右の余白を引き、名前を並べる幅は 208px。
// 画面では空白にまとまる改行を除いて、base のフォントの幅で行数を見積もる
import { wrap } from "../../base"
import type { CardSize } from "../project"

export function estimatedCardHeight(size: CardSize, name: string, tags: number, priority: boolean): number {
  if (size === "small") return 29
  const lines = size === "large" ? wrap(name.trim().replace(/\s+/g, " "), 208, { size: 13, weight: 400 }).length : 1
  const foot = tags > 0 ? 14 : priority ? 10 : 0
  return 38 + Math.max(1, lines) * 19 + foot
}
