// チケットカードを初めて測るまでの高さ（px）。幅 226px から枠と左右の余白を引くと、13px の全角で16字。
// 名前の改行は空白にまとまる。半角の英数字は全角の半分として、折り返す行を見積もる
import type { CardSize } from "../project"

export function estimatedCardHeight(size: CardSize, name: string, tags: number, priority: boolean): number {
  if (size === "small") return 29
  let units = 0
  if (size === "large") {
    for (const ch of name) units += ch.charCodeAt(0) < 128 ? 1 : 2
  }
  const lines = Math.max(1, Math.ceil(units / 32))
  const foot = tags > 0 ? 14 : priority ? 10 : 0
  return 38 + lines * 19 + foot
}
